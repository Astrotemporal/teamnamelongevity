import random
import numpy as np
import pandas as pd
import networkx as nx
import matplotlib.pyplot as plt
from tqdm import tqdm

import torch
import torch.nn as nn
import torch.optim as optim
from torch.utils.data import DataLoader, TensorDataset

# --- 1. NEURAL NETWORK ARCHITECTURE (FIXED DIMENSIONS) ---

class SparsityAwareFusionNetwork(nn.Module):
    def __init__(self, esm_dim=1280, hidden_dim=128):
        super(SparsityAwareFusionNetwork, self).__init__()
        
        # Semantic Stream (ESM Sequence Representation)
        self.esm_encoder = nn.Sequential(
            nn.Linear(esm_dim, hidden_dim),
            nn.BatchNorm1d(hidden_dim),
            nn.ReLU(),
            nn.Dropout(0.3)
        )
        
        # Topological Stream (L3 Structure)
        self.topo_encoder = nn.Sequential(
            nn.Linear(1, 16),
            nn.ReLU(),
            nn.Linear(16, hidden_dim)  # Projected to match ESM hidden size
        )
        
        # Dynamic Sparsity Gating Network
        # Inputs: Degree of Node A, Degree of Node B, and the L3 Score
        self.gate_network = nn.Sequential(
            nn.Linear(3, 16),
            nn.ReLU(),
            nn.Linear(16, 2),
            nn.Softmax(dim=1)          # Outputs sum to 1: [weight_esm, weight_topo]
        )
        
        # Classification Head
        # FIXED: Input dim is hidden_dim * 4 (512 features) because combined_esm 
        # and combined_topo are both concatenated shapes of (Batch, hidden_dim * 2).
        self.classifier = nn.Sequential(
            nn.Linear(hidden_dim * 4, 32),  
            nn.ReLU(),
            nn.Dropout(0.3),
            nn.Linear(32, 1)           # Outputs raw logit
        )
        
    def forward(self, esm_a, esm_b, l3_score, deg_a, deg_b):
        # Process ESM vectors symmetrically
        feat_esm_a = self.esm_encoder(esm_a)
        feat_esm_b = self.esm_encoder(esm_b)
        combined_esm = torch.cat([feat_esm_a + feat_esm_b, torch.abs(feat_esm_a - feat_esm_b)], dim=1)
        
        # Process structural L3 score symmetrically across network dimensions
        feat_topo = self.topo_encoder(l3_score)
        combined_topo = torch.cat([feat_topo, feat_topo], dim=1)
        
        # Compute dynamic gating coefficients based on local graph sparsity context
        sparsity_context = torch.cat([deg_a, deg_b, l3_score], dim=1)
        gate_weights = self.gate_network(sparsity_context)
        
        weight_esm = gate_weights[:, 0].unsqueeze(1)
        weight_topo = gate_weights[:, 1].unsqueeze(1)
        
        # Apply dynamic attention weights and fuse structural+semantic representations
        fused_vector = torch.cat([combined_esm * weight_esm, combined_topo * weight_topo], dim=1)
        
        logit = self.classifier(fused_vector)
        return logit

# --- 2. EXISTING SCORING PIPELINE HEURISTICS ---

def l3_score(G, a, b):
    if a == b or G.has_edge(a, b): return 0.0
    Na, Nb = set(G.neighbors(a)), set(G.neighbors(b))
    score = 0.0
    for u in Na:
        for v in Nb:
            if G.has_edge(u, v):
                score += 1 / np.sqrt(G.degree(u) * G.degree(v))
    return score

def mask_edges(G, test_frac=0.1, seed=42):
    random.seed(seed)
    edges = list(G.edges())
    n_test = int(test_frac * len(edges))
    test_edges = random.sample(edges, n_test)
    G_train = G.copy()
    G_train.remove_edges_from(test_edges)
    return G_train, test_edges

def sample_negative_edges(G, n, seed=42):
    random.seed(seed)
    nodes = list(G.nodes())
    negatives = set()
    while len(negatives) < n:
        a, b = random.sample(nodes, 2)
        if a > b: a, b = b, a
        if not G.has_edge(a, b): negatives.add((a, b))
    return list(negatives)

def jaccard_score(G, a, b):
    if a == b or G.has_edge(a, b): return 0.0
    Na, Nb = set(G.neighbors(a)), set(G.neighbors(b))
    union = Na | Nb
    return len(Na & Nb) / len(union) if len(union) > 0 else 0.0

def adamic_adar_score(G, a, b):
    if a == b or G.has_edge(a, b): return 0.0
    common = set(G.neighbors(a)) & set(G.neighbors(b))
    return sum(1 / np.log(G.degree(z)) for z in common if G.degree(z) > 1)

def esm_cosine_similarity(v1, v2):
    norm_a, norm_b = np.linalg.norm(v1), np.linalg.norm(v2)
    return float(np.dot(v1, v2) / (norm_a * norm_b)) if norm_a and norm_b else 0.0

# --- 3. CONSTRUCT EVALUATION TARGET PAIRS ---

G_train, positive_edges = mask_edges(G, test_frac=0.1, seed=42)
negative_edges = sample_negative_edges(G, n=100*len(positive_edges), seed=42)

pairs = positive_edges + negative_edges
labels = np.array([1] * len(positive_edges) + [0] * len(negative_edges))

# Generate structural and biological feature spaces
l3_scores, jaccard_scores, adamic_scores, esm_scores = [], [], [], []
esm_a_list, esm_b_list, deg_a_list, deg_b_list = [], [], [], []

# Read structural dimensionality from existing embedding dictionary keys
esm_dim = len(next(iter(protein_embeddings.values())))
zero_fallback = np.zeros(esm_dim)

print("Calculating pipeline edge metrics and formatting neural features...")
for a, b in tqdm(pairs):
    l3_val = l3_score(G_train, a, b)
    l3_scores.append(l3_val)
    jaccard_scores.append(jaccard_score(G_train, a, b))
    adamic_scores.append(adamic_adar_score(G_train, a, b))
    
    # Extract structural ESM vector sequence features
    emb_a = protein_embeddings.get(a, zero_fallback)
    emb_b = protein_embeddings.get(b, zero_fallback)
    esm_a_list.append(emb_a)
    esm_b_list.append(emb_b)
    esm_scores.append(esm_cosine_similarity(emb_a, emb_b))
    
    # Extract topological density boundaries directly out of G_train
    deg_a_list.append(G_train.degree(a) if G_train.has_node(a) else 0)
    deg_b_list.append(G_train.degree(b) if G_train.has_node(b) else 0)

# Build baseline metric DataFrame
results = pd.DataFrame({
    "protein_1": [a for a, b in pairs],
    "protein_2": [b for a, b in pairs],
    "label": labels,
    "l3_score": l3_scores,
    "jaccard_score": jaccard_scores,
    "adamic_adar_score": adamic_scores,
    "esm_similarity_score": esm_scores
})

# --- 4. PREPARE TORCH TENSORS & LOG TRANSFORMS ---

# Log transforms normalize rapid topological degree scaling skews
t_esm_a = torch.tensor(np.array(esm_a_list), dtype=torch.float32)
t_esm_b = torch.tensor(np.array(esm_b_list), dtype=torch.float32)
t_l3 = torch.tensor(np.log1p(l3_scores), dtype=torch.float32).unsqueeze(1)
t_deg_a = torch.tensor(np.log1p(deg_a_list), dtype=torch.float32).unsqueeze(1)
t_deg_b = torch.tensor(np.log1p(deg_b_list), dtype=torch.float32).unsqueeze(1)
t_labels = torch.tensor(labels, dtype=torch.float32).unsqueeze(1)

# Build batch training loaders
dataset = TensorDataset(t_esm_a, t_esm_b, t_l3, t_deg_a, t_deg_b, t_labels)
dataloader = DataLoader(dataset, batch_size=256, shuffle=True)

# --- 5. EXECUTE NETWORK TRAINING ---

device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
print(f"Training fusion processor running on execution unit: {device}")

model = SparsityAwareFusionNetwork(esm_dim=esm_dim, hidden_dim=128).to(device)
criterion = nn.BCEWithLogitsLoss()
optimizer = optim.Adam(model.parameters(), lr=0.001, weight_decay=1e-5)

model.train()
epochs = 5 
for epoch in range(epochs):
    epoch_loss = 0.0
    for b_esm_a, b_esm_b, b_l3, b_deg_a, b_deg_b, b_y in dataloader:
        b_esm_a, b_esm_b = b_esm_a.to(device), b_esm_b.to(device)
        b_l3, b_deg_a, b_deg_b, b_y = b_l3.to(device), b_deg_a.to(device), b_deg_b.to(device), b_y.to(device)
        
        optimizer.zero_grad()
        logits = model(b_esm_a, b_esm_b, b_l3, b_deg_a, b_deg_b)
        loss = criterion(logits, b_y)
        loss.backward()
        optimizer.step()
        
        epoch_loss += loss.item() * b_y.size(0)
    print(f"   Epoch {epoch+1:02d}/{epochs} | Cross-Entropy Loss: {epoch_loss / len(dataset):.5f}")

# --- 6. GENERATE FUSION PREDICTIONS VIA INFERENCE ---

model.eval()
all_predictions = []
with torch.no_grad():
    eval_loader = DataLoader(dataset, batch_size=512, shuffle=False)
    for b_esm_a, b_esm_b, b_l3, b_deg_a, b_deg_b, _ in eval_loader:
        b_esm_a, b_esm_b = b_esm_a.to(device), b_esm_b.to(device)
        b_l3, b_deg_a, b_deg_b = b_l3.to(device), b_deg_a.to(device), b_deg_b.to(device)
        
        logits = model(b_esm_a, b_esm_b, b_l3, b_deg_a, b_deg_b)
        probs = torch.sigmoid(logits)
        all_predictions.extend(probs.cpu().numpy().flatten())

results["nn_fusion_score"] = np.array(all_predictions)

# --- 7. PRECISION@RANK CALCULATION ---

def add_precision_at_rank(df, score_col):
    ranked = df.sort_values(score_col, ascending=False).reset_index(drop=True)
    ranked["rank"] = np.arange(1, len(ranked) + 1)
    ranked["cumulative_true"] = ranked["label"].cumsum()
    ranked["precision_at_rank"] = ranked["cumulative_true"] / ranked["rank"]
    return ranked

ranked_l3 = add_precision_at_rank(results, "l3_score")
ranked_jaccard = add_precision_at_rank(results, "jaccard_score")
ranked_adam = add_precision_at_rank(results, "adamic_adar_score")
ranked_esm = add_precision_at_rank(results, "esm_similarity_score")
ranked_nn = add_precision_at_rank(results, "nn_fusion_score")

random_baseline = results["label"].mean()
random_ranked = results.sample(frac=1, random_state=42).reset_index(drop=True)
random_ranked["rank"] = np.arange(1, len(random_ranked) + 1)
random_ranked["cumulative_true"] = random_ranked["label"].cumsum()
random_ranked["precision_at_rank"] = random_ranked["cumulative_true"] / random_ranked["rank"]

# --- 8. GRAPH VISUALIZATION PERFORMANCE PLOT ---

plt.figure(figsize=(9, 6))
plt.plot(ranked_l3["rank"], ranked_l3["precision_at_rank"], label="L3 Topology Only", alpha=0.8)
plt.plot(ranked_jaccard["rank"], ranked_jaccard["precision_at_rank"], label="Jaccard Topology Only", alpha=0.6)
plt.plot(ranked_adam["rank"], ranked_adam["precision_at_rank"], label="Adamic-Adar Topology Only", alpha=0.6)
plt.plot(ranked_esm["rank"], ranked_esm["precision_at_rank"], label="ESM Cosine Only", alpha=0.8)
plt.plot(ranked_nn["rank"], ranked_nn["precision_at_rank"], label="Gated NN: ESM + L3 Fusion", linewidth=2.5, color='black')

plt.axhline(random_baseline, linestyle="--", color='red', label=f"Random Baseline ({random_baseline:.4f})")
plt.xscale("log")
plt.xlabel("Rank Threshold (Log Scale)")
plt.ylabel("Precision @ Rank")
plt.title("Link Prediction Signature: Gated Multimodal Attention vs Baseline Heuristics")
plt.legend(loc="upper right")
plt.grid(True, which="both", ls="--", alpha=0.5)
plt.tight_layout()
plt.show()
import pandas as pd
import networkx as nx
import torch
import numpy as np
from tqdm import tqdm

def fast_l3_score_batch(G, target, candidate_nodes):
    """Vector-optimized localized path scanner for a target node versus prospects."""
    if not G.has_node(target):
        return {c: 0.0 for c in candidate_nodes}
        
    target_neighbors = set(G.neighbors(target))
    deg_target = G.degree(target)
    
    scores = {}
    for c in candidate_nodes:
        if c == target or G.has_edge(target, c) or not G.has_node(c):
            scores[c] = 0.0
            continue
            
        c_neighbors = set(G.neighbors(c))
        # Find path intersections via 1-hop step overlap
        common_paths = target_neighbors & c_neighbors
        
        # Look for L3 links (paths across edge pairs connecting target neighbors to candidate neighbors)
        l3_val = 0.0
        for u in target_neighbors:
            for v in c_neighbors:
                if G.has_edge(u, v):
                    l3_val += 1.0 / np.sqrt(G.degree(u) * G.degree(v))
        scores[c] = l3_val
    return scores

# 1. SETUP: Reload the original graph and your model
# Assuming you have G_original loaded from your pickle
G_knockout = G.copy()
target_a = 'ENSG00000000005'
target_b = 'ENSG00000061656'

# Verify edge exists
if G_knockout.has_edge(target_a, target_b):
    G_knockout.remove_edge(target_a, target_b)
    print(f"Edge {target_a} <-> {target_b} masked successfully.")

# 2. DEFINE CANDIDATE SET (Every other protein in the network)
all_proteins = list(G.nodes())
candidates = [p for p in all_proteins if p != target_a]

# 3. RUN INFERENCE
# We need to evaluate:
# A) Neural Network Fusion (Gated)
# B) ESM Only (Baseline)

results = []
model.eval()

# Helper for ESM similarity
def get_esm_sim(p1, p2):
    v1 = protein_embeddings_db.get(p1, np.zeros(esm_dim))
    v2 = protein_embeddings_db.get(p2, np.zeros(esm_dim))
    return esm_cosine_similarity(v1, v2)

print("Running Knockout Inference...")
for cand in tqdm(candidates):
    # Prepare features for NN
    l3_val = fast_l3_score_batch(G_knockout, target_a, [cand])[cand]
    
    # NN Prediction
    t_esm_a = torch.tensor(protein_embeddings_db[target_a], dtype=torch.float32).unsqueeze(0).to(device)
    t_esm_b = torch.tensor(protein_embeddings_db[cand], dtype=torch.float32).unsqueeze(0).to(device)
    t_l3 = torch.tensor([[np.log1p(l3_val)]], dtype=torch.float32).to(device)
    t_deg_a = torch.tensor([[np.log1p(G_knockout.degree(target_a))]], dtype=torch.float32).to(device)
    t_deg_b = torch.tensor([[np.log1p(G_knockout.degree(cand))]], dtype=torch.float32).to(device)
    
    with torch.no_grad():
        nn_score = torch.sigmoid(model(t_esm_a, t_esm_b, t_l3, t_deg_a, t_deg_b)).item()
    
    # ESM Baseline
    esm_score = get_esm_sim(target_a, cand)
    
    results.append({
        'candidate': cand,
        'nn_score': nn_score,
        'esm_score': esm_score,
        'is_ground_truth': G.has_edge(target_a, cand)
    })

df_results = pd.DataFrame(results)

# 4. EVALUATE PERFORMANCE
# See where the masked edge (target_b) ranks in both methods
target_b_rank_nn = df_results.sort_values('nn_score', ascending=False).index.get_loc(df_results[df_results['candidate'] == target_b].index[0])
target_b_rank_esm = df_results.sort_values('esm_score', ascending=False).index.get_loc(df_results[df_results['candidate'] == target_b].index[0])

print(f"\nKnockout Result:")
print(f"Masked edge (Target B) rank in NN: {target_b_rank_nn}")
print(f"Masked edge (Target B) rank in ESM: {target_b_rank_esm}")
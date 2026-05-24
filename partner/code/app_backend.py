import os
import pickle
import numpy as np
import networkx as nx
import torch
import torch.nn as nn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from typing import List, Dict

app = FastAPI(title="Sparsity-Aware PPI Predictor Engine")

# --- 1. NEURAL NETWORK ARCHITECTURE RECONSTRUCTION ---

class SparsityAwareFusionNetwork(nn.Module):
    def __init__(self, esm_dim=1280, hidden_dim=128):
        super(SparsityAwareFusionNetwork, self).__init__()
        self.esm_encoder = nn.Sequential(
            nn.Linear(esm_dim, hidden_dim),
            nn.BatchNorm1d(hidden_dim),
            nn.ReLU(),
            nn.Dropout(0.3)
        )
        self.topo_encoder = nn.Sequential(
            nn.Linear(1, 16),
            nn.ReLU(),
            nn.Linear(16, hidden_dim)
        )
        self.gate_network = nn.Sequential(
            nn.Linear(3, 16),
            nn.ReLU(),
            nn.Linear(16, 2),
            nn.Softmax(dim=1)
        )
        self.classifier = nn.Sequential(
            nn.Linear(hidden_dim * 4, 32),  
            nn.ReLU(),
            nn.Dropout(0.3),
            nn.Linear(32, 1)
        )
        
    def forward(self, esm_a, esm_b, l3_score, deg_a, deg_b):
        feat_esm_a = self.esm_encoder(esm_a)
        feat_esm_b = self.esm_encoder(esm_b)
        combined_esm = torch.cat([feat_esm_a + feat_esm_b, torch.abs(feat_esm_a - feat_esm_b)], dim=1)
        
        feat_topo = self.topo_encoder(l3_score)
        combined_topo = torch.cat([feat_topo, feat_topo], dim=1)
        
        sparsity_context = torch.cat([deg_a, deg_b, l3_score], dim=1)
        gate_weights = self.gate_network(sparsity_context)
        
        weight_esm = gate_weights[:, 0].unsqueeze(1)
        weight_topo = gate_weights[:, 1].unsqueeze(1)
        
        fused_vector = torch.cat([combined_esm * weight_esm, combined_topo * weight_topo], dim=1)
        return self.classifier(fused_vector)

# --- 2. GLOBAL STATE APP LIFETIME LIFTERS ---

MODEL_PATH = "fusion_model.pt"
METADATA_PATH = "app_graph_data.pkl"

model = None
G_train = None
esm_dim = 1280
device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

# Mock/Placeholder dictionary simulating database storage of ESM embeddings
# Replace or populate this with your actual global `protein_embeddings` dictionary
protein_embeddings_db: Dict[str, np.ndarray] = {} 

@app.on_event("startup")
def load_assets():
    global model, G_train, esm_dim
    if not os.path.exists(MODEL_PATH) or not os.path.exists(METADATA_PATH):
        raise FileNotFoundError("Serialized model weights or graph components are missing.")
        
    with open(METADATA_PATH, "rb") as f:
        meta = pickle.load(f)
        G_train = meta["G_train"]
        esm_dim = meta["esm_dim"]
        
    model = SparsityAwareFusionNetwork(esm_dim=esm_dim, hidden_dim=128)
    model.load_state_dict(torch.load(MODEL_PATH, map_location=device))
    model.to(device)
    model.eval()
    print(f"Backend loaded assets onto execution hardware: {device}")

# --- 3. RUNTIME PIPELINE LOCAL SCORING ---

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

# --- 4. API ROUTING CONTROL STRUCTURES ---

class PredictionRequest(BaseModel):
    orf_id: str
    top_n: int = 50

class InteractionResult(BaseModel):
    candidate_id: str
    probability: float
    l3_score: float
    degree: int

@app.post("/predict", response_model=List[InteractionResult])
async def predict_interactions(payload: PredictionRequest):
    target = payload.orf_id
    
    # Validation step checks structural catalog listings
    if target not in protein_embeddings_db and not G_train.has_node(target):
        raise HTTPException(status_code=404, detail=f"ORFid '{target}' not located in active database profiles.")
        
    target_emb = protein_embeddings_db.get(target, np.zeros(esm_dim))
    deg_target = G_train.degree(target) if G_train.has_node(target) else 0
    
    # Compile entire tracking framework matrix versus all other proteins
    candidates = [node for node in G_train.nodes() if node != target and not G_train.has_edge(target, node)]
    if not candidates:
        return []
        
    # Pre-score sub-neighborhood features
    l3_map = fast_l3_score_batch(G_train, target, candidates)
    
    # Fast tensor serialization arrays
    esm_a_list, esm_b_list = [], []
    l3_list, deg_a_list, deg_b_list = [], [], []
    
    zero_fallback = np.zeros(esm_dim)
    for c in candidates:
        esm_a_list.append(target_emb)
        esm_b_list.append(protein_embeddings_db.get(c, zero_fallback))
        l3_list.append(l3_map[c])
        deg_a_list.append(deg_target)
        deg_b_list.append(G_train.degree(c) if G_train.has_node(c) else 0)
        
    # Convert vectors into tensor pipelines and scale distributions symmetrically
    t_esm_a = torch.tensor(np.array(esm_a_list), dtype=torch.float32).to(device)
    t_esm_b = torch.tensor(np.array(esm_b_list), dtype=torch.float32).to(device)
    t_l3 = torch.tensor(np.log1p(l3_list), dtype=torch.float32).unsqueeze(1).to(device)
    t_deg_a = torch.tensor(np.log1p(deg_a_list), dtype=torch.float32).unsqueeze(1).to(device)
    t_deg_b = torch.tensor(np.log1p(deg_b_list), dtype=torch.float32).unsqueeze(1).to(device)
    
    # Vectorized parallel execution matrix block pass
    with torch.no_grad():
        logits = model(t_esm_a, t_esm_b, t_l3, t_deg_a, t_deg_b)
        probs = torch.sigmoid(logits).cpu().numpy().flatten()
        
    # Assembly sort response mapping profiles
    results = []
    for i, c in enumerate(candidates):
        results.append(InteractionResult(
            candidate_id=c,
            probability=float(probs[i]),
            l3_score=float(l3_list[i]),
            degree=int(deg_b_list[i])
        ))
        
    # Order by highest probability score
    results.sort(key=lambda x: x.probability, reverse=True)
    return results[:payload.top_n]
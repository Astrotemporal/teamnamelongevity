import os
import networkx as nx
import numpy as np
import pandas as pd
import streamlit as st

# -----------------------------------------------------------------------------
# 1. PAGE SETUP & CONFIGURATION
# -----------------------------------------------------------------------------
st.set_page_config(
    page_title="Interactome-L3 MVP",
    page_icon="🧬",
    layout="wide"
)

st.title("🧬 Interactome-L3: Topology Discovery Engine")
st.markdown("### Minimal Viable Product running on the HuRI Human Interactome")
st.write("Input a systematic ORF ID to score and predict its most likely protein-protein interaction partners using unnormalized path-3 topology.")

# -----------------------------------------------------------------------------
# 2. DATA LOADING & CACHING LAYER
# -----------------------------------------------------------------------------
@st.cache_data
@st.cache_data
def load_data_and_network():
    # 1. Load the network from your local HuRI TSV
    tsv_path = "HuRI (3).tsv"
    if not os.path.exists(tsv_path):
        st.error(f"Could not find network file '{tsv_path}'. Please ensure it is in the same folder as this script.")
        st.stop()
        
    edges = pd.read_csv(tsv_path, sep="\t", header=None, names=["protein_1", "protein_2"])
    
    G = nx.from_pandas_edgelist(
        edges,
        source="protein_1",
        target="protein_2",
        create_using=nx.Graph()
    )
    
    # 2. Load your mapping DataFrame from the local Pickle file
    pkl_path = "protein_sequences.pkl"
    if not os.path.exists(pkl_path):
        st.error(f"Could not find sequence file '{pkl_path}'. Please ensure it is in the same folder as this script.")
        st.stop()
        
    mapping_df = pd.read_pickle(pkl_path)
    
    # --- DYNAMIC COLUMN DETECTION TRAIT ---
    # Find the Ensembl column
    ensembl_col = [c for c in mapping_df.columns if "ensembl" in c.lower()]
    ensembl_key = ensembl_col[0] if ensembl_col else "Ensembl_ID"
    
    # Find the sequence column
    seq_col = [c for c in mapping_df.columns if "seq" in c.lower()]
    seq_key = seq_col[0] if seq_col else "Sequence"
    
    # Find the human-readable ID column (checking for UniProt, ORF, Name, etc.)
    orf_col = [c for c in mapping_df.columns if any(x in c.lower() for x in ["uniprot", "orf", "name", "symbol"])]
    orf_key = orf_col[0] if orf_col else mapping_df.columns[1] # fallback to 2nd column if nothing hits
    
    # Create bidirectional dictionaries for rapid lookups
    ensembl_to_orf = dict(zip(mapping_df[ensembl_key], mapping_df[orf_key]))
    orf_to_ensembl = dict(zip(mapping_df[orf_key], mapping_df[ensembl_key]))
    ensembl_to_seq = dict(zip(mapping_df[ensembl_key], mapping_df[seq_key]))
    
    return G, ensembl_to_orf, orf_to_ensembl, ensembl_to_seq

# Unpack our optimized global data representations
G_full, ensembl_to_orf, orf_to_ensembl, ensembl_to_seq = load_data_and_network()

# Collect nodes that exist in our network
all_network_nodes = sorted(list(G_full.nodes()))

# Find out how many can be translated back to human-readable ORF names
available_orfs = sorted([ensembl_to_orf[node] for node in all_network_nodes if node in ensembl_to_orf])

# Fallback pattern: If mapping is empty or not matching HuRI names yet, use raw network tokens
if not available_orfs:
    available_orfs = all_network_nodes
    USING_RAW_NODES = True
else:
    USING_RAW_NODES = False

# -----------------------------------------------------------------------------
# 3. INTERACTIVE SIDEBAR UI
# -----------------------------------------------------------------------------
st.sidebar.header("Target Query Configuration")

selected_user_input = st.sidebar.selectbox(
    "Select or Type Target Protein ID:",
    available_orfs
)

top_k = st.sidebar.slider(
    "Max candidates to display",
    min_value=5,
    max_value=100,
    value=20
)

# Translate selected target back to raw Ensembl ID if mapping matches
target_node = orf_to_ensembl.get(selected_user_input, selected_user_input) if not USING_RAW_NODES else selected_user_input

# -----------------------------------------------------------------------------
# 4. FAST PRODUCTION L3 SCORING ENGINE (NO MASKING)
# -----------------------------------------------------------------------------
def run_l3_production_search(G, target):
    if target not in G:
        return pd.DataFrame()
        
    target_neighbors = set(G.neighbors(target))
    records = []
    
    # Calculate path-3 lengths against all potential candidates globally
    for candidate in G.nodes():
        if candidate == target:
            continue
            
        cand_neighbors = set(G.neighbors(candidate))
        
        # Unnormalized L3 logic: Simply counting valid path linkages
        l3_score = 0.0
        for u in target_neighbors:
            for v in cand_neighbors:
                if G.has_edge(u, v):
                    l3_score += 1.0
                    
        # Check tracking metadata status 
        already_interacts = G.has_edge(target, candidate)
        
        # Map IDs back to human readable variants for output transparency
        display_name = ensembl_to_orf.get(candidate, candidate)
        sequence_snippet = ensembl_to_seq.get(candidate, "No sequence mapped")
        if sequence_snippet != "No sequence mapped" and len(sequence_snippet) > 30:
            sequence_snippet = f"{sequence_snippet[:30]}..."
            
        records.append({
            "Protein (Ensembl)": candidate,
            "Protein (ORF ID)": display_name,
            "Unnormalized L3 Score": l3_score,
            "Sequence Snippet": sequence_snippet,
            "is_known": already_interacts
        })
        
    return pd.DataFrame(records)

# Run pipeline execution
results_df = run_l3_production_search(G_full, target_node)

# -----------------------------------------------------------------------------
# 5. SPLIT OUTPUT UI PRESENTATION
# -----------------------------------------------------------------------------
# Network health metrics card layout
st.sidebar.markdown("---")
st.sidebar.metric("Total HuRI Nodes", f"{G_full.number_of_nodes():,}")
st.sidebar.metric("Total HuRI Edges", f"{G_full.number_of_edges():,}")
st.sidebar.metric("Target Local Degree", f"{G_full.degree(target_node) if target_node in G_full else 0}")

if results_df.empty:
    st.warning(f"Target node **{selected_user_input}** has 0 connected components or is missing from the HuRI graph.")
else:
    # Separate streams based on physical graph ground truth status
    novel_df = results_df[results_df["is_known"] == False].sort_values(by="Unnormalized L3 Score", ascending=False).reset_index(drop=True)
    known_df = results_df[results_df["is_known"] == True].sort_values(by="Unnormalized L3 Score", ascending=False).reset_index(drop=True)

    tab1, tab2 = st.tabs(["🚀 Novel Interaction Discoveries", "✅ Validated Known Interactions"])

    with tab1:
        st.subheader("Top Predictive Targets (No Existing Edge in HuRI)")
        st.markdown("These proteins are structural path-3 neighbors. They are highly likely to interact but haven't been validated in this network snapshot yet.")
        
        display_columns = ["Protein (ORF ID)", "Protein (Ensembl)", "Unnormalized L3 Score", "Sequence Snippet"]
        st.dataframe(novel_df[display_columns].head(top_k), use_container_width=True)

    with tab2:
        st.subheader("Verified Network Connections (Validation Set)")
        st.markdown("This tab displays candidates that **already share an active edge** in your data file. High values here mathematically prove your layout is working.")
        
        if known_df.empty:
            st.info("No verified neighbors exist for this specific sequence selection.")
        else:
            st.dataframe(known_df[display_columns].head(top_k), use_container_width=True)

import streamlit as st
import requests
import pandas as pd

st.set_page_config(
    page_title="Gated Multimodal PPI Predictor",
    layout="wide"
)

# --- HEADER SECTION ---
st.title("Gated Multimodal Protein Interaction Predictor")
st.markdown("""
This production interface leverages a **Sparsity-Aware Fusion Network** combining 
**ESM Protein Sequence Language Embeddings** and **L3 Topological Graph Path Frameworks** to forecast missing link connections across high-density biological networks.
""")

# --- SIDEBAR CONFIGURATION ---
st.sidebar.header("Query Configuration")
backend_url = st.sidebar.text_input("API Engine Backend URL", value="http://127.0.0.1:8000/predict")
top_n = st.sidebar.slider("Maximum Candidate Targets Return Profile", min_value=5, max_value=200, value=25)

# --- DATA SUBMISSION CONTROLS ---
st.subheader("Interactive Target Screening Lookup")
target_orf = st.text_input("Input Target Query Protein (ORFid / Ensembl ID):", placeholder="e.g., ENSG00000142208")

if st.button("Compute Interaction Affinities", type="primary"):
    if not target_orf.strip():
        st.warning("Please enter a valid target tracker identifier string.")
    else:
        with st.spinner("Assembling structural feature vectors and resolving network weights..."):
            try:
                payload = {"orf_id": target_orf.strip(), "top_n": top_n}
                response = requests.post(backend_url, json=payload, timeout=30)
                
                if response.status_code == 404:
                    st.error(f"Target vector profile lookup fail: {response.json()['detail']}")
                elif response.status_code != 200:
                    st.error("Engine failed processing calculation tensor block matrices.")
                else:
                    data = response.json()
                    
                    if not data:
                        st.info("No unlinked network interaction targets detected matching current filter states.")
                    else:
                        df_res = pd.DataFrame(data)
                        df_res.columns = ["Candidate Target", "Interaction Probability", "L3 Path Value", "Candidate Degree"]
                        
                        st.success("Successfully processed predictive inferences across graph boundaries!")
                        
                        # Display results in full width
                        st.write("### Top Ranked Predicted Partners")
                        st.dataframe(
                            df_res.style.format({
                                "Interaction Probability": "{:.4f}",
                                "L3 Path Value": "{:.2f}"
                            }).background_gradient(subset=["Interaction Probability"], cmap="Blues"),
                            use_container_width=True
                        )
                            
            except requests.exceptions.ConnectionError:
                st.error("Could not communicate with the FastAPI processing engine. Is your backend server running?")

# --- PERSISTENT PERFORMANCE BENCHMARKS (ALWAYS VISIBLE) ---
st.divider()
st.write("### Performance Benchmark")

# First Image
st.image("link_prediction_performance.png", caption="Precision @ Rank for various link prediction methods")
st.caption("Figure 1: Comparison of Link Prediction Models. Performance is evaluated by masking 10% of known HuRI interactions and sampling negative interactions at a 100:1 ratio. The model aims to rank the held-out positive interactions highly. We plot precision as a function of rank across various methods. 'L3' represents the count of length-3 paths connecting two nodes. The neural network integrates both L3 topology and ESM sequence embeddings, dynamically weighting each input based on protein degree; for instance, ESM is prioritized for sparser proteins where L3 scores are less reliable.")

st.write("---") 

# Second Image
st.image("L3_vs_esm.png", caption="Comparative Analysis: L3 Topology vs ESM Embeddings")
st.caption("Figure 2: Performance Benchmarking of Topological vs. Sequential Architectures in Target Identification. Comparative ranking results for disease-associated hub proxies (TNMD and SPAG4) demonstrating the superior sensitivity of L3 Topology over ESM-based embeddings.")
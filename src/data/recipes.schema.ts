import type { AttributeKey, Domain, Metric } from "./proteins.schema";

export interface RecipeTarget {
  symbol: string;
  preferredOrf?: string;
  rationale?: string;
}

export interface RecipeCitation {
  label: string;
  url: string;
}

export interface ProteinRecipe {
  id: string;
  domain: Domain;
  title: string;
  summary: string;
  rationale: string;
  targets: RecipeTarget[];
  expectedPartners: string[];
  decoys?: string[];
  attributeFilter: AttributeKey[];
  metricsOfInterest: Metric[];
  citations: RecipeCitation[];
  generatedBy: "claude" | "human";
  generatedAt: string;
}

export interface RecipesFile {
  version: string;
  generatedAt: string;
  recipes: ProteinRecipe[];
}

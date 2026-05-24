import recipesRaw from "./recipes.json";
import type { Domain } from "./proteins.schema";
import type { ProteinRecipe, RecipesFile } from "./recipes.schema";

export const RECIPES_FILE = recipesRaw as RecipesFile;

export function getRecipes(domain?: Domain): ProteinRecipe[] {
  if (!domain) return RECIPES_FILE.recipes;
  return RECIPES_FILE.recipes.filter((r) => r.domain === domain);
}

export function getRecipe(id: string): ProteinRecipe | undefined {
  return RECIPES_FILE.recipes.find((r) => r.id === id);
}

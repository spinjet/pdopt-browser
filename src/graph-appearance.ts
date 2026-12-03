export const graphSpacing = {
  sameRank: { min: 0.1, max: 3, initial: 0.78 },
  betweenRanks: { min: 0.1, max: 4, initial: 1.25 },
} as const;

export interface GraphAppearance {
  sameRank: number;
  betweenRanks: number;
  noNodeColours: boolean;
  showNodeDetails: boolean;
  detailIds?: string[];
  showEvidence?: boolean;
  probabilityBars?: boolean;
  routing?: "curved" | "straight";
  edgeWidth?: number;
  headSpacing?: number;
  tailSpacing?: number;
}

export const defaultGraphAppearance: GraphAppearance = {
  sameRank: graphSpacing.sameRank.initial,
  betweenRanks: graphSpacing.betweenRanks.initial,
  noNodeColours: false,
  showNodeDetails: true,
};

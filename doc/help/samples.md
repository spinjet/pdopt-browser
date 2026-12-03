## Sampling

Choose a query with current results and generate seeded draws from its joint posterior. Within each selected numerical bin, the sampler draws uniformly from the intersection of the bin and the finite sampling bounds. Brush axes or select points to inspect the same rows across plots and the table.

To predict more variables, select inputs present in the sample or supply fixed values. Choose outputs, fit or reuse surrogates, and review held-out validation before applying the predictions. The ZIP export identifies sampled, fixed and predicted columns. Variation in predicted columns reflects variation across draws and does not quantify the model’s residual uncertainty.

**Resample observed rows** draws from positive posterior cells supported by the attached CSV. Within each cell it selects a matching source row with replacement and keeps its columns together. The supported mass is shown before drawing. When coverage is partial, confirming **Sample the supported subset** conditions the sample on the cells with matching rows.

**Choose next simulations** uses the current study setup to generate a seeded pool of candidates in the full or query-reduced domain. It excludes observed duplicates and keeps only predicted-feasible candidates. Starting from the observed designs, it repeatedly picks the candidate farthest from its nearest observed or already selected design. Distances use numeric ranges and categorical matches. The shortlist ZIP includes the design IDs, values, and a manifest.

## Optimisation Study · Run

Fit surrogate models and review the held-out errors and missed constraint violations. Relative MAE expresses the average numeric error as a share of the observed range. Then search the retained regions.

Review response errors and held-out feasibility before searching. The direct comparison uses the shared holdout. The near-limit table shows recorded and predicted values on individual rows. Gaussian process intervals are conditional on the supplied parent values. The validation panel reports how often the nominal intervals covered the observed response.

Choose **Full domain** to search the configured variable bounds and allowed categories. **Query-reduced domain** searches the retained query cells. **Compare both** runs both searches against the same validated model, objectives, and engineering constraints. The budget applies separately to each search. Duplicate candidates can make the evaluated count smaller than the budget.

In Explore, compare the two Pareto fronts and inspect full-domain designs flagged **Outside retained cells**. The retained share of the design domain weights numeric intervals by their widths and categorical states equally. Retained posterior mass uses query probabilities. Saved runs keep their original problem and search settings.

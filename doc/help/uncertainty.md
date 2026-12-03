## Uncertainty and sensitivity

Open this study view to propagate variations through the configured response models. Set the base inputs manually, or start from a saved Pareto or shortlisted design. Choose which responses and failure criteria to report.

- **Independent distributions** draw each uncertain input separately. Use fixed values, uniform or triangular ranges, a bounded normal distribution, or equally weighted categorical choices.
- **Empirical joint rows** use values from the same observed CSV row for every selected input.
- **Joint posterior** draws from the study query. Uniform draws use the saved bin definitions. Observed-row draws preserve the observed combinations inside supported posterior cells.

Output summaries report the mean, standard deviation and 5th, 50th and 95th percentiles of usable predictions. Joint pass rate checks every selected criterion together. Wilson intervals describe Monte Carlo uncertainty in estimated event frequencies. Held-out errors describe the surrogate. Input-range checks use observed marginal ranges, so review joint training coverage separately when choosing a candidate.

**Morris sensitivity screening** changes one independent numerical input at a time in quantile space. The mean absolute elementary effect measures typical response change per unit quantile, and the spread of signed effects reflects variation across trajectories. Dependent draws instead show conditional associations grouped by states or fitted bins.

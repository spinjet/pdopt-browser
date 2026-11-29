## States & training

Select a variable to edit its states or set bin boundaries for continuous values. Review the usable rows, then train the conditional probability tables before running a query.

Select a variable to see its current states on the left and its settings on the right. New numeric columns with fractional values or at least five distinct integers use five equal-width bins from the observed minimum to maximum. Text, mixed values and integer columns with fewer than five distinct values start as categorical.

Open **Advanced variable settings** to change binning, bounds, label precision or parameter mode. **Apply settings and refit** fits the saved definitions to the current CSV. Review any flagged query evidence after changing the meaning of a state.

The bar under the tabs shows training readiness and row coverage. Review any incompatible values after replacing the data. You can refit a variable or explicitly exclude those rows before training. Open **Advanced training settings** to choose the estimator or smoothing.

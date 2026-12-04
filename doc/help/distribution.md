## Results · Query results

Inspect the query as a chart or table. For queries with more than two targets, select a heatmap slice. Use Export figure for publication graphics or Export table CSV for the filtered rows.

Heatmap cells remain square as the plot resizes. The horizontal axis runs from the first state on the left to the last state on the right. The vertical axis runs from the first state at the bottom to the last state at the top. The exported heatmap uses the same order.

For a three-target query, open **3D view** and drag the cube or focus it and use the arrow keys. Scroll over the plot, use **+** and **−**, or adjust the **Zoom** slider. Hover over a cell to read its three state values and joint probability. The axes and probability scale are in the side panel.

Move **Minimum joint probability** to hide cells below the cutoff. The slider starts at zero and reaches the highest cell probability in the full query. Cells exactly at the cutoff stay visible. The same cutoff applies when viewing a slice and when exporting the cube.

Use **Solid cube** to show the entire cube. Increase **Cube transparency** to reveal interior cells. The three named axes extend past the cube. The cube faces cover any part of an axis behind them. **Cutaway** removes layers from the selected end up to the slice. **Single slice** isolates the selected layer. Use **Slice normal** to choose its axis and **Slice value** to choose a state. Switch to **Diagram** to inspect the same slice in 2D. **Export figure** saves the current rotation, zoom, transparency and slice as SVG or PNG.

Use **1D marginal** for a vertical-bar histogram of one target. Use the toolbar below it to select the variable and switch to the prior with **Show prior**. The posterior is the default. The export dialog lets you choose either distribution. Use **2D marginal** to show a heatmap for a pair from a query with three or more targets. A marginal sums over every state of each omitted target under the original query evidence. A slice shows only the combinations at its selected state. The marginal heatmap uses its own probability scale, and **Export figure** saves the displayed marginal.

In **Export figure**, set the width in millimetres and keep **Auto height** or enter a custom height. The figure fits proportionally in those dimensions. **Compact layout** reduces the space around the plot. Choose a query expression, custom caption, or no caption. Hide the colorbar or slice labels where available, or select individual heatmap slice labels.

Set the colorbar's length, thickness, and decimal places independently of the probabilities shown in cells. Under **Text sizes**, change the sizes of the caption, slice labels, axis names, plot ticks and values, colorbar title, and colorbar ticks. The preview is used for both SVG and PNG.

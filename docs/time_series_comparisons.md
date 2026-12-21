# Comparing training runs in Time Series

Suppose you have four learning rates and three seeds each. Some runs stopped
early. You want to check validation loss and accuracy at the same training step,
then inspect how much the seeds disagree.

1. Select the runs. Use **F** to filter names and Shift-click to select a
   range. Double-click a checkbox to isolate one run. **Undo** restores the
   previous selection and drawing order. Hover a shortened label for the full
   name, or use the edit button to give it a local alias.
2. Pin validation loss and accuracy. For recurring metrics, press **Ctrl+K**
   (**⌘K** on macOS), choose **Auto-pin scalar metrics by regex** and enter
   `^eval/(loss|accuracy)$`. Matching scalar cards are added up to the pin
   limit. Stopping the rule keeps the pins.
3. Press **C** and choose **Latest common step**. Star the baseline. Each
   signed difference is the row value minus the baseline value in the metric's
   original units. Click a metric or its Δ to sort. Click a run to highlight
   it on the charts. CSV and Markdown export all rows.
4. Hover a scalar chart and press **I** to freeze the inspector. Compare
   the raw and smoothed values, actual step and sample status. Press **Esc**
   to dismiss it. To see the older inline tables, enable step selection and
   data tables in Settings.
5. Set the horizontal axis to **Step**, then turn on **Aggregate seeds** in
   Settings. For names like `adamw-lr3e-4-seed0` and `adamw-lr3e-4-seed1`,
   leave the grouping field blank. Hover a grouped curve to see its sample
   count. The inspector and comparison table still show the individual runs.
6. Choose **Workspaces** and save the view. **Fixed runs** keeps the matched
   selection in drawing order. **Live filter** follows matching runs on
   refresh until you manually edit the selection or run filter. Workspace
   JSON contains identifiers and view settings. It does not contain event
   files. Import it against a compatible log directory.

## Reading the results

The comparison uses raw observations returned by the data provider. A provider
may sample a long series. The latest common step must occur in every selected
run and pinned scalar. If one metric logs on a different schedule, use a fixed
step to see which samples are nearby. Nearest samples are labeled and do not
produce a paired difference. A run that ended before the requested step shows
no value there.

**Latest per series** and the minimum and maximum modes can compare different
steps. Check the displayed sample steps. The interval mean weights each finite
observation equally and requires coverage of the requested interval.

Grouped curves smooth each run before aggregating. At each step, only runs
with finite observations contribute. Repeated steps within a run use the last
observation. Bands require at least two observations. The percentile band
shows the middle half of the observed values. The standard deviation band
spans one population standard deviation on either side of the mean. Both
describe spread across runs. Neither is a confidence interval for the mean.

## Navigating charts

Press **X** to link horizontal zoom. Enter a range, then use **[** and **]**
to pan by a quarter of the window. **Backspace** undoes a shared zoom.
The shared range travels with the dashboard URL. **Z** resets the hovered
chart and **Shift+Z** resets all charts. **G** toggles chart focus. Press
**?** for the full shortcut list.

import {
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { i18n, TimechartView } from "@life-editor/shared";
import { useTimechartLabels } from "../../src/schedule/useTimechartLabels";

/*
 * The Timechart tab opens on its list of charts (#3004). The suites written
 * against the chart of every goal and todo open it as a person does: by its
 * card, once the first read has drawn the list.
 */
export async function openAllChart(): Promise<void> {
  fireEvent.click(
    await screen.findByRole("button", {
      name: i18n.t("timechart.charts.open", {
        title: i18n.t("timechart.charts.allTitle"),
      }),
    }),
  );
}

/*
 * The chart's own frame while nothing has arrived. The tab shows its list
 * over the first read now, so the chart's skeleton is drawn here on its own,
 * with the tab's words.
 */
export function renderLoadingTimechart(todayKey: string): void {
  const copy = renderHook(() => useTimechartLabels()).result.current;
  render(
    <TimechartView
      goals={[]}
      links={[]}
      todos={[]}
      todayKey={todayKey}
      narrow={false}
      isLoading
      loadFailed={false}
      onRetry={() => {}}
      labels={copy.chart}
      onMoveGoal={async () => {}}
    />,
  );
}

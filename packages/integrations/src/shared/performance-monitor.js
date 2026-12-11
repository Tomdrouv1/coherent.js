/**
 * Render timing for the adapters' `enablePerformanceMonitoring` option.
 * core's monitor is internal since 3.0 and nothing in the adapters reads the
 * timings back, so this keeps the calls without the 2.x monitor behind them.
 */
export const performanceMonitor = {
  startRender() {
    return performance.now();
  },
  endRender(start) {
    return performance.now() - start;
  },
};

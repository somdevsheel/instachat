import { useState, useCallback } from 'react';
import logger from '@instachat/shared/src/utils/logger';

const usePullToRefresh = (refreshFn) => {
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    try {
      setRefreshing(true);
      await refreshFn();
    } catch (err) {
      logger.error('Refresh error:', err);
    } finally {
      setRefreshing(false);
    }
  }, [refreshFn]);

  return { refreshing, onRefresh };
};

export default usePullToRefresh;

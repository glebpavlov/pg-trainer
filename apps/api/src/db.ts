import { config } from './config.js';
import { pg } from './pgTypes.js';

export const appPool = new pg.Pool({
  connectionString: config.appDbUrl,
  max: 6,
  options: '-c timezone=UTC -c datestyle=ISO,MDY',
});

appPool.on('error', (error) => {
  console.error('[app-db] idle client error:', error.message);
});

import { isLiveMode } from '../config/runtime';
import type { Api } from './api';
import { liveApi } from './http/liveApi';
import { mockApi } from './mock';

/**
 * The single data source used by the app: the real API in live mode
 * (EXPO_PUBLIC_API_URL set), bundled demo data otherwise.
 */
export const api: Api = isLiveMode ? liveApi : mockApi;

export type { Api } from './api';

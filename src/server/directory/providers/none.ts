import type { DirectoryProvider } from '../types';

/** Used when no directory is configured. */
export const noneDirectoryProvider: DirectoryProvider = {
  id: 'none',
  label: 'Not connected',
  isConfigured: () => false,
  async query() {
    throw new Error('Directory service is not configured: set DIRECTORY_PROVIDER and its connection settings');
  },
};

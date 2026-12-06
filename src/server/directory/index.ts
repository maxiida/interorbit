import type { DirectoryEntity, DirectoryProvider } from './types';
import { httpMdmDirectoryProvider } from './providers/httpMdm';
import { noneDirectoryProvider } from './providers/none';

export * from './types';

const PROVIDERS: Record<string, DirectoryProvider> = {
  [httpMdmDirectoryProvider.id]: httpMdmDirectoryProvider,
  [noneDirectoryProvider.id]: noneDirectoryProvider,
};

/**
 * Selects the directory backend.
 *   DIRECTORY_PROVIDER=http-mdm | none
 * When unset, uses http-mdm if its variables are present, otherwise none.
 * To add a backend: implement DirectoryProvider in ./providers and register it here.
 */
export function getDirectoryProvider(): DirectoryProvider {
  const selected = (process.env.DIRECTORY_PROVIDER || '').trim().toLowerCase();
  if (selected) return PROVIDERS[selected] ?? noneDirectoryProvider;
  return httpMdmDirectoryProvider.isConfigured() ? httpMdmDirectoryProvider : noneDirectoryProvider;
}

export function isDirectoryConfigured(entity: DirectoryEntity = 'employee'): boolean {
  return getDirectoryProvider().isConfigured(entity);
}

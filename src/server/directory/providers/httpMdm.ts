import type { DirectoryEntity, DirectoryPage, DirectoryProvider, DirectoryQuery, DirectoryRecord } from '../types';

/**
 * Reference adapter for a paged REST master-data API.
 *
 *   GET {baseUrl}?AccessKey=..&ModelName=EO&EntityName=MDM_Employee
 *       &PageIndex=1&PageSize=20&UpdateDate=20000101
 *       &Searchlist=[{"ObjectName":"Code","Operator":"=","GroupId":0,"Value":"..."}]
 *   → { ErrorCode, ErrorMessage, ResultTotalCount, QueryResult: [...] }
 *
 * Env: MDM_BASE_URL, MDM_ACCESS_KEY
 *      ORG_MAPPING_MDM_BASE_URL / ORG_MAPPING_MDM_ACCESS_KEY (optional, organizations only)
 */

const ENTITIES: Record<DirectoryEntity, { entityName: string; modelName: string }> = {
  employee: { entityName: 'MDM_Employee', modelName: 'EO' },
  organization: { entityName: 'MDM_Organization', modelName: 'EO' },
  orgRegionMapping: { entityName: 'MDM_SCAOrganMapping', modelName: 'PJ' },
};

function endpoint(entity: DirectoryEntity) {
  if (entity !== 'employee') {
    return {
      baseUrl: process.env.ORG_MAPPING_MDM_BASE_URL || process.env.MDM_BASE_URL || '',
      accessKey: process.env.ORG_MAPPING_MDM_ACCESS_KEY || process.env.MDM_ACCESS_KEY || '',
    };
  }
  return {
    baseUrl: process.env.MDM_BASE_URL || '',
    accessKey: process.env.MDM_ACCESS_KEY || '',
  };
}

function extractRows(json: unknown): DirectoryRecord[] {
  if (Array.isArray(json)) return json as DirectoryRecord[];
  if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>;
    for (const key of ['QueryResult', 'data', 'Data', 'result', 'Result', 'list', 'rows']) {
      if (Array.isArray(obj[key])) return obj[key] as DirectoryRecord[];
    }
  }
  return [];
}

export const httpMdmDirectoryProvider: DirectoryProvider = {
  id: 'http-mdm',
  label: 'MDM (REST)',

  isConfigured(entity: DirectoryEntity = 'employee') {
    const { baseUrl, accessKey } = endpoint(entity);
    return Boolean(baseUrl && accessKey);
  },

  async query(query: DirectoryQuery): Promise<DirectoryPage> {
    const { baseUrl, accessKey } = endpoint(query.entity);
    if (!baseUrl || !accessKey) {
      throw new Error(`MDM not configured: missing ${query.entity !== 'employee' ? 'ORG_MAPPING_MDM_* or ' : ''}MDM_BASE_URL / MDM_ACCESS_KEY`);
    }

    const url = new URL(baseUrl);
    url.searchParams.set('AccessKey', accessKey);
    url.searchParams.set('ModelName', ENTITIES[query.entity].modelName);
    url.searchParams.set('EntityName', ENTITIES[query.entity].entityName);
    // Organization endpoints historically use a lower-case page parameter.
    url.searchParams.set(query.entity === 'employee' ? 'PageIndex' : 'pageIndex', String(query.page ?? 1));
    url.searchParams.set('PageSize', String(query.pageSize ?? 20));
    url.searchParams.set('UpdateDate', query.updatedSince ?? '20000101');
    url.searchParams.set('Searchlist', JSON.stringify(
      (query.filters ?? []).map((f) => ({ ObjectName: f.field, Operator: f.op, GroupId: 0, Value: f.value })),
    ));

    if (!query.silent) {
      console.log('[directory:http-mdm] →', url.toString().replace(accessKey, '***'));
    }

    const res = await fetch(url.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(query.timeoutMs ?? 8000),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      if (!query.silent) console.error(`[directory:http-mdm] ← ${res.status}`, text.slice(0, 200));
      throw new Error(`MDM API error (${res.status})`);
    }

    const json = (await res.json()) as { ErrorCode?: unknown; ErrorMessage?: string; ResultTotalCount?: unknown };
    if (json && typeof json === 'object' && json.ErrorCode != null && String(json.ErrorCode) !== '0') {
      throw new Error(`MDM API returned an error: ${json.ErrorMessage || `ErrorCode=${String(json.ErrorCode)}`}`);
    }

    return {
      rows: extractRows(json),
      totalCount: Number((json as { ResultTotalCount?: unknown })?.ResultTotalCount || 0),
    };
  },
};

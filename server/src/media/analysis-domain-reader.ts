import { parseAnalysisData } from '@volleyball-monitoring/contracts'
import { Client } from 'minio'

/** Reads the provider's own JSON out of a stored AnalysisData object. */
export function createAnalysisDomainReader(environment: NodeJS.ProcessEnv = process.env) {
  let client: Client | null = null
  const connect = () => {
    const endpoint = new URL(environment.MINIO_ENDPOINT ?? 'http://minio:9000')
    return new Client({
      endPoint: endpoint.hostname,
      port: Number(endpoint.port || (endpoint.protocol === 'https:' ? 443 : 80)),
      useSSL: endpoint.protocol === 'https:',
      accessKey: environment.MINIO_ACCESS_KEY ?? '',
      secretKey: environment.MINIO_SECRET_KEY ?? '',
      pathStyle: true,
    })
  }
  return async (asset: { bucket: string; objectKey: string }): Promise<unknown> => {
    client ??= connect()
    const parts: Buffer[] = []
    for await (const part of await client.getObject(asset.bucket, asset.objectKey))
      parts.push(part as Buffer)
    return JSON.parse(parseAnalysisData(new Uint8Array(Buffer.concat(parts))).domainJson)
  }
}

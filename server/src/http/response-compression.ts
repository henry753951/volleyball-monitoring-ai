import compress from '@fastify/compress'
import type { FastifyInstance } from 'fastify'

const ENCODINGS = ['br', 'gzip'] as const

export async function registerResponseCompression(app: FastifyInstance) {
  await app.register(compress, {
    encodings: [...ENCODINGS],
    globalDecompression: false,
    threshold: 1_024,
  })
}

/** Route option for overlay chunks: a private media type that packs well but no mime table knows. */
export const overlayChunkCompression = {
  customTypes: /^application\/vnd\.volleyball\.analysis-frame-chunk\+flatbuffers(?:;|$)/u,
  encodings: [...ENCODINGS],
  threshold: 1_024,
}

import { gzipHtml } from '../utils/gzipHtml'

export default defineNitroPlugin(nitro => {
  nitro.hooks.hook('render:response', (response, { event }) =>
    gzipHtml(response, getRequestHeader(event, 'accept-encoding'), event.path),
  )
})

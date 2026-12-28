/**
 * Which balls are open on a page, e.g. `points` or `spike@2-0`. It is in the address, so a link
 * shows the same balls and the way back closes them instead of leaving the page.
 */
export function useScoutFilm() {
  const route = useRoute()
  const router = useRouter()
  const { path } = route
  const read = () => (typeof route.query.film === 'string' ? route.query.film : null)
  const film = ref(read())
  watch(
    () => route.query.film,
    () => {
      if (route.path === path) film.value = read()
    },
  )
  function open(key: string) {
    const another = film.value !== null
    film.value = key
    const query = { ...router.currentRoute.value.query, film: key }
    void (another ? router.replace({ query }) : router.push({ query }))
  }
  function close() {
    if (film.value === null) return
    film.value = null
    const current = router.currentRoute.value
    if (current.path !== path || !current.query.film) return
    const { film: _film, ...query } = current.query
    const previous: unknown = window.history.state?.back
    // Opened here: go back over it. Opened by a link: there is nothing of ours to go back to.
    if (typeof previous === 'string' && previous === router.resolve({ path, query }).fullPath)
      router.back()
    else void router.replace({ query })
  }
  return { film, open, close }
}

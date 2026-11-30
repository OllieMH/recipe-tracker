import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronRight, Plus, Search, Star, UtensilsCrossed } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { useFavorites, useRecipeList, visibleRecipes, type RecipeListItem } from '@/lib/recipes'
import { useListCounts, useShoppingLists } from '@/lib/shopping'
import { coverOf, thumbPathOf, useSignedUrls } from '@/lib/images'
import { recentlyOpened } from '@/lib/recent'
import RecipeImage from '@/components/RecipeImage'
import InstallHint from '@/components/InstallHint'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

/** How many recipes each row shows: one row of four on wide screens, two by two on a phone. */
const ROW = 4

const thumbOf = (r: RecipeListItem) => {
  const cover = coverOf(r.recipe_images)
  return cover ? thumbPathOf(cover.path) : null
}

function Section({ title, more, children }: { title: string; more?: { to: string; label: string }; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3 border-b border-foreground/20 pb-1.5">
        <h2 className="text-xl font-bold tracking-tight">{title}</h2>
        {more && (
          <Link to={more.to} className="shrink-0 text-sm text-muted-foreground underline hover:text-foreground">
            {more.label}
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

function RecipeRow({
  recipes, urls, favorites,
}: { recipes: RecipeListItem[]; urls: Map<string, string> | undefined; favorites: Set<string> | undefined }) {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
      {recipes.map((r) => {
        const thumb = thumbOf(r)
        return (
          <li key={r.id}>
            <Link to={`/oppskrift/${r.id}`} className="group block rounded-lg focus-visible:outline-2 focus-visible:outline-ring">
              <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg bg-secondary text-muted-foreground">
                {thumb ? (
                  <RecipeImage url={urls?.get(thumb)} alt="" className="h-full transition-transform group-hover:scale-[1.03]" />
                ) : (
                  <UtensilsCrossed className="size-7 opacity-50" aria-hidden />
                )}
                {favorites?.has(r.id) && (
                  <span className="absolute right-2 top-2 rounded-full bg-background/90 p-1.5">
                    <Star className="size-4 fill-berry text-berry" aria-label="Favoritt" />
                  </span>
                )}
              </div>
              <h3 className="mt-2 line-clamp-2 font-bold leading-snug group-hover:underline">{r.title}</h3>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

export default function HomePage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const recipes = useRecipeList()
  const favorites = useFavorites(user?.id)
  const lists = useShoppingLists()
  const counts = useListCounts()
  const [query, setQuery] = useState('')
  // Read once per visit; opening a recipe and coming back mounts the page again.
  const [opened] = useState(recentlyOpened)

  const visible = useMemo(() => visibleRecipes(recipes.data ?? [], user?.id), [recipes.data, user?.id])

  const { recent, favs, newest } = useMemo(() => {
    const byId = new Map(visible.map((r) => [r.id, r]))
    // A private copy replaces the original in `visible`; follow an opened original to the copy.
    const copyOf = new Map(visible.filter((r) => r.parent_id).map((r) => [r.parent_id as string, r]))
    const seen = new Set<string>()
    const recent: RecipeListItem[] = []
    for (const id of opened) {
      const r = byId.get(id) ?? copyOf.get(id)
      if (r && !seen.has(r.id)) {
        seen.add(r.id)
        recent.push(r)
      }
      if (recent.length === ROW) break
    }
    const favs = visible.filter((r) => favorites.data?.has(r.id)).slice(0, ROW)
    // Newest first already (the list query sorts by created_at).
    const newest = visible.slice(0, ROW)
    return { recent, favs, newest }
  }, [visible, opened, favorites.data])

  const thumbUrls = useSignedUrls([...recent, ...favs, ...newest].map(thumbOf))

  // Lists with something left to buy first, then the newest; three is enough here.
  const shownLists = useMemo(() => {
    const open = (id: string) => counts.data?.get(id)?.open ?? 0
    return [...(lists.data ?? [])].sort((a, b) => Number(open(b.id) > 0) - Number(open(a.id) > 0)).slice(0, 3)
  }, [lists.data, counts.data])

  function onSearch(e: FormEvent) {
    e.preventDefault()
    const q = query.trim()
    navigate(q ? `/oppskrifter?q=${encodeURIComponent(q)}` : '/oppskrifter')
  }

  const rowProps = { urls: thumbUrls.data, favorites: favorites.data }

  return (
    <main className="mx-auto max-w-5xl space-y-8 p-4 pb-16">
      <InstallHint />
      <form onSubmit={onSearch} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            enterKeyHint="search"
            placeholder="Søk i oppskrifter"
            aria-label="Søk i oppskrifter"
            className="h-11 pl-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Button type="button" className="h-11" onClick={() => navigate('/ny')}>
          <Plus aria-hidden /> Ny oppskrift
        </Button>
      </form>

      <Section title="Handlelister" more={{ to: '/handleliste', label: 'Alle lister' }}>
        {lists.data && lists.data.length === 0 ? (
          <p className="text-muted-foreground">
            Ingen lister ennå. <Link to="/handleliste" className="font-semibold text-foreground underline">Lag en handleliste</Link>.
          </p>
        ) : (
          <ul className="divide-y divide-border/60 rounded-lg border border-border bg-card">
            {shownLists.map((l) => {
              const c = counts.data?.get(l.id)
              return (
                <li key={l.id}>
                  <Link to={`/handleliste/${l.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-accent">
                    <span className="min-w-0 flex-1 truncate font-semibold">{l.name}</span>
                    <span className="shrink-0 text-sm text-muted-foreground">
                      {c && c.total > 0 ? (c.open > 0 ? `${c.open} igjen` : 'Alt avhuket') : 'Tom'}
                    </span>
                    <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </Section>

      {recipes.isLoading && <p className="text-sm text-muted-foreground">Laster oppskrifter …</p>}
      {recipes.isError && <p role="alert" className="text-sm text-destructive">Kunne ikke hente oppskrifter.</p>}

      {recipes.data && visible.length === 0 && (
        <p className="py-6 text-center text-muted-foreground">
          Ingen oppskrifter ennå. <Link to="/ny" className="font-semibold text-foreground underline">Lag eller importer den første</Link>.
        </p>
      )}

      {recent.length > 0 && (
        <Section title="Sist åpnet">
          <RecipeRow recipes={recent} {...rowProps} />
        </Section>
      )}

      {favs.length > 0 && (
        <Section title="Favoritter" more={{ to: '/oppskrifter?fane=favoritter', label: `Alle favoritter (${favorites.data?.size ?? favs.length})` }}>
          <RecipeRow recipes={favs} {...rowProps} />
        </Section>
      )}

      {newest.length > 0 && (
        <Section title="Nytt i kokeboka" more={{ to: '/oppskrifter', label: `Alle oppskrifter (${visible.length})` }}>
          <RecipeRow recipes={newest} {...rowProps} />
        </Section>
      )}
    </main>
  )
}

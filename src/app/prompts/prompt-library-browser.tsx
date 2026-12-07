"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { PromptDeleteButton, PromptFavoriteButton } from "./prompt-action-buttons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PROMPT_CATEGORIES, type PromptLibraryItem } from "@/lib/prompts";

type SortOrder = "newest" | "oldest" | "updated";
type PromptTypeFilter = "all" | "image" | "video";

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
  }).format(new Date(value));
}

export function PromptLibraryBrowser({
  prompts,
  favoriteIds: initialFavoriteIds,
  previewMode,
}: {
  prompts: PromptLibraryItem[];
  favoriteIds: string[];
  previewMode: boolean;
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [promptType, setPromptType] = useState<PromptTypeFilter>("all");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  const [favoriteIds, setFavoriteIds] = useState(
    () => new Set(initialFavoriteIds),
  );
  const [deletedIds, setDeletedIds] = useState(() => new Set<string>());

  const visiblePrompts = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase();
    return prompts
      .filter((prompt) => !deletedIds.has(prompt.id))
      .filter((prompt) => category === "all" || prompt.category === category)
      .filter(
        (prompt) => promptType === "all" || prompt.prompt_type === promptType,
      )
      .filter((prompt) => !favoritesOnly || favoriteIds.has(prompt.id))
      .filter((prompt) => {
        if (!normalizedSearch) {
          return true;
        }
        const searchable = [
          prompt.title,
          prompt.prompt,
          prompt.category,
          prompt.prompt_type,
          prompt.creatorLabel,
          ...prompt.tags,
          ...Object.values(prompt.workflow_settings).filter(
            (value): value is string | number =>
              typeof value === "string" || typeof value === "number",
          ),
        ]
          .join(" ")
          .toLocaleLowerCase();
        return searchable.includes(normalizedSearch);
      })
      .sort((left, right) => {
        const leftDate = new Date(
          sortOrder === "updated" ? left.updated_at : left.created_at,
        ).getTime();
        const rightDate = new Date(
          sortOrder === "updated" ? right.updated_at : right.created_at,
        ).getTime();
        return sortOrder === "oldest"
          ? leftDate - rightDate
          : rightDate - leftDate;
      });
  }, [
    category,
    deletedIds,
    favoriteIds,
    favoritesOnly,
    prompts,
    promptType,
    search,
    sortOrder,
  ]);

  return (
    <div className="space-y-6">
      <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-[minmax(240px,1fr)_160px_160px_170px_170px_auto]">
        <div className="space-y-2 2xl:col-span-2">
          <label className="text-small font-medium text-secondary" htmlFor="prompt-search">
            Search prompts
          </label>
          <Input
            id="prompt-search"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search title, prompt, category, or tag"
            value={search}
          />
        </div>
        <div className="space-y-2">
          <label className="text-small font-medium text-secondary" htmlFor="prompt-category-filter">
            Category
          </label>
          <select
            className="h-10 w-full rounded-md border border-border bg-surface px-3 text-body text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            id="prompt-category-filter"
            onChange={(event) => setCategory(event.target.value)}
            value={category}
          >
            <option value="all">All categories</option>
            {PROMPT_CATEGORIES.map((promptCategory) => (
              <option key={promptCategory} value={promptCategory}>
                {promptCategory}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <label className="text-small font-medium text-secondary" htmlFor="prompt-type-filter">
            Prompt type
          </label>
          <select
            className="h-10 w-full rounded-md border border-border bg-surface px-3 text-body text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            id="prompt-type-filter"
            onChange={(event) =>
              setPromptType(event.target.value as PromptTypeFilter)
            }
            value={promptType}
          >
            <option value="all">All prompt types</option>
            <option value="image">Image prompts</option>
            <option value="video">Video / motion prompts</option>
          </select>
        </div>
        <div className="space-y-2">
          <label className="text-small font-medium text-secondary" htmlFor="prompt-sort">
            Sort
          </label>
          <select
            className="h-10 w-full rounded-md border border-border bg-surface px-3 text-body text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            id="prompt-sort"
            onChange={(event) =>
              setSortOrder(event.target.value as SortOrder)
            }
            value={sortOrder}
          >
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="updated">Recently updated</option>
          </select>
        </div>
        <div className="flex items-end">
          <Button
            aria-pressed={favoritesOnly}
            className="w-full"
            onClick={() => setFavoritesOnly((current) => !current)}
            size="md"
            type="button"
            variant={favoritesOnly ? "secondary" : "outline"}
          >
            {favoritesOnly ? "Showing favorites" : "Favorites"}
          </Button>
        </div>
      </div>

      {visiblePrompts.length === 0 ? (
        <EmptyState
          className="min-h-56 rounded-md border border-border-subtle bg-surface"
          title={prompts.length ? "No prompts match these filters" : "No prompts saved yet"}
          description={
            prompts.length
              ? "Try a different search or category."
              : "Create a prompt to make it available to your workspace."
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {visiblePrompts.map((prompt) => (
            <article
              className="flex min-h-64 flex-col rounded-md border border-border-subtle bg-surface p-5"
              key={prompt.id}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link
                    className="text-h3 font-semibold text-foreground hover:text-primary-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                    href={`/prompts/${prompt.id}`}
                  >
                    {prompt.title}
                  </Link>
                  <p className="mt-2 line-clamp-4 min-h-20 whitespace-pre-wrap break-words text-ui leading-5 text-secondary">
                    {prompt.prompt}
                  </p>
                </div>
                {favoriteIds.has(prompt.id) ? (
                  <span
                    aria-label="Favorite"
                    className="shrink-0 text-accent"
                    title="Favorite"
                  >
                    ★
                  </span>
                ) : null}
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <Badge variant="secondary">{prompt.category}</Badge>
                <Badge variant="outline">
                  {prompt.prompt_type === "video" ? "Video / motion" : "Image"}
                </Badge>
                {prompt.tags.slice(0, 3).map((tag) => (
                  <Badge key={tag} variant="outline">
                    {tag}
                  </Badge>
                ))}
                {prompt.tags.length > 3 ? (
                  <span className="self-center text-caption text-muted">
                    +{prompt.tags.length - 3}
                  </span>
                ) : null}
              </div>

              <div className="mt-auto grid grid-cols-2 gap-3 border-t border-border-subtle pt-4">
                <div>
                  <p className="text-caption text-muted">Creator</p>
                  <p className="mt-1 truncate text-small text-secondary">
                    {prompt.creatorLabel}
                  </p>
                </div>
                <div>
                  <p className="text-caption text-muted">Updated</p>
                  <time
                    className="mt-1 block text-small text-secondary"
                    dateTime={prompt.updated_at}
                  >
                    {formatDate(prompt.updated_at)}
                  </time>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Link
                  className="inline-flex h-8 items-center rounded-md px-3 text-small font-medium text-secondary hover:bg-surface-elevated hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  href={`/prompts/${prompt.id}`}
                >
                  Open
                </Link>
                {prompt.prompt_type === "image" ? (
                  <Link
                    className="inline-flex h-8 items-center rounded-md bg-primary-action px-3 text-small font-medium text-primary-action-foreground hover:bg-primary-action/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                    href={`/generator?promptId=${prompt.id}`}
                  >
                    Use in Generator
                  </Link>
                ) : (
                  <Button
                    disabled
                    size="sm"
                    title="Video generation is not implemented yet."
                    type="button"
                    variant="outline"
                  >
                    Video workflow pending
                  </Button>
                )}
                <PromptFavoriteButton
                  initialFavorite={favoriteIds.has(prompt.id)}
                  onChange={(favorite) =>
                    setFavoriteIds((current) => {
                      const next = new Set(current);
                      if (favorite) {
                        next.add(prompt.id);
                      } else {
                        next.delete(prompt.id);
                      }
                      return next;
                    })
                  }
                  previewMode={previewMode}
                  promptId={prompt.id}
                />
                {prompt.canEdit ? (
                  <Link
                    className="inline-flex h-8 items-center rounded-md px-3 text-small font-medium text-secondary hover:bg-surface-elevated hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                    href={`/prompts/${prompt.id}/edit`}
                  >
                    Edit
                  </Link>
                ) : null}
                {prompt.canEdit ? (
                  <PromptDeleteButton
                    onDeleted={() =>
                      setDeletedIds((current) => new Set(current).add(prompt.id))
                    }
                    previewMode={previewMode}
                    promptId={prompt.id}
                  />
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}
      <p className="text-small text-muted">
        {visiblePrompts.length} {visiblePrompts.length === 1 ? "prompt" : "prompts"}
        {previewMode ? " · Preview data only" : ""}
      </p>
    </div>
  );
}

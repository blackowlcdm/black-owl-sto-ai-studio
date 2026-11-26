import { site } from "@/lib/site";

export default function Home() {
  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8"
    >
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-medium tracking-tight text-foreground sm:text-3xl">
          {site.name}
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-muted sm:text-base">
          {site.description}
        </p>
      </div>
      <section
        aria-label="Studio workspace"
        className="flex flex-1 rounded-md border border-border bg-surface px-5 py-8 sm:px-6"
      >
        <p className="text-sm leading-6 text-muted">
          The studio canvas is ready.
        </p>
      </section>
    </main>
  );
}

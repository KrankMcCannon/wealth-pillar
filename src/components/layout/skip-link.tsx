export function SkipLink({ label }: Readonly<{ label: string }>) {
  return (
    <a
      href="#content-start"
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-60 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-md focus:bg-background focus:px-3 focus:text-sm focus:text-foreground"
    >
      {label}
    </a>
  );
}

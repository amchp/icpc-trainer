import { APP_LOCALES, type AppLocale } from "@icpc-trainer/shared";

// Inline SVG instead of emoji: Windows renders flag emoji as plain "US"/"ES" letters.
export function LocaleFlag({ locale, className }: { readonly locale: AppLocale; readonly className?: string }): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 16" aria-hidden="true" className={`overflow-hidden rounded-[3px] ring-1 ring-white/15 ${className ?? "h-3 w-[18px]"}`}>
      {locale === APP_LOCALES.Spanish ? (
        <>
          <rect width="24" height="16" fill="#c60b1e" />
          <rect y="4" width="24" height="8" fill="#ffc400" />
        </>
      ) : (
        <>
          <rect width="24" height="16" fill="#fff" />
          {[0, 2, 4, 6, 8, 10, 12].map((stripe) => (
            <rect key={stripe} y={(stripe * 16) / 13} width="24" height={16 / 13} fill="#b22234" />
          ))}
          <rect width="10" height={(7 * 16) / 13} fill="#3c3b6e" />
        </>
      )}
    </svg>
  );
}

import type { AppLocale } from "@icpc-trainer/shared";

function perLocale<T>(create: (locale: AppLocale) => T): (locale: AppLocale) => T {
  const cache = new Map<AppLocale, T>();
  return (locale) => {
    let formatter = cache.get(locale);
    if (formatter === undefined) {
      formatter = create(locale);
      cache.set(locale, formatter);
    }
    return formatter;
  };
}

const numbers = perLocale((locale) => new Intl.NumberFormat(locale));
const percentages = perLocale((locale) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }));
const dates = perLocale((locale) => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }));
const dateTimes = perLocale((locale) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }));
const relativeTimes = perLocale((locale) => new Intl.RelativeTimeFormat(locale, { style: "narrow" }));
const months = perLocale((locale) => new Intl.DateTimeFormat(locale, { month: "short", year: "numeric" }));
const collators = perLocale((locale) => new Intl.Collator(locale, { sensitivity: "base", numeric: true }));

export const formatNumber = (value: number, locale: AppLocale): string =>
  numbers(locale).format(value);

export const formatPercent = (value: number, locale: AppLocale): string =>
  percentages(locale).format(value / 100);

export const formatDate = (value: Date | string, locale: AppLocale): string =>
  dates(locale).format(typeof value === "string" ? new Date(value) : value);

export const formatDateTime = (value: Date | string, locale: AppLocale): string =>
  dateTimes(locale).format(typeof value === "string" ? new Date(value) : value);

export const formatSolveAge = (date: Date, locale: AppLocale): string => {
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 60) return relativeTimes(locale).format(-minutes, "minute");
  if (minutes < 1440) return relativeTimes(locale).format(-Math.floor(minutes / 60), "hour");
  if (minutes < 30 * 1440) return relativeTimes(locale).format(-Math.floor(minutes / 1440), "day");
  return months(locale).format(date);
};

export const compareText = (left: string, right: string, locale: AppLocale): number =>
  collators(locale).compare(left, right);

/**
 * The Agora X wordmark: the brand/wordmark text style (Sofia Sans Extra
 * Condensed Bold 21/21, +2%), as v4 / Μπάρα κορυφής draws it. Text, not a
 * picture, so it takes the colour of where it stands.
 */
import { cn } from '@/lib/utils';
import { useTranslation } from '@/hooks/use-translation';

export function Wordmark({ className }: { className?: string }) {
  const { t } = useTranslation();
  return <span className={cn('ag-brand-wordmark whitespace-nowrap', className)}>{t('v4.wordmark')}</span>;
}

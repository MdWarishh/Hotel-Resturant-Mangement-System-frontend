'use client';

import { useCallback } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * Keeps a list's page number and filters in the URL (?page=5&status=confirmed),
 * so Back from a detail page, or a refresh, returns to the same place.
 *
 * Changing any filter goes back to page 1, unless `page` is passed too.
 */
export const useListParams = () => {
  const searchParams = useSearchParams();

  const getParam = (name) => searchParams.get(name) || '';
  const page = Math.max(1, parseInt(searchParams.get('page'), 10) || 1);

  const setParams = useCallback((changes) => {
    const next = new URLSearchParams(window.location.search);
    Object.entries({ page: 1, ...changes }).forEach(([name, value]) => {
      const isDefault = !value || (name === 'page' && value === 1);
      if (isDefault) next.delete(name);
      else next.set(name, String(value));
    });

    const query = next.toString();
    // replace, not push: Back should leave the list, not walk through every page
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }, []);

  return { page, getParam, setParams };
};

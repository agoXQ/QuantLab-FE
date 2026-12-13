import { queryOptions, useQuery } from '@tanstack/react-query';
import { formulaApi } from '@/api/formula';
import { QUANTLAB_PROFILE, type FormulaProfile } from '@/dsl/profile';

function catalogueOptions(profile: FormulaProfile) {
  return queryOptions({
    queryKey: ['formula-catalogue', profile],
    queryFn: ({ signal }) => formulaApi.getCatalogue(profile, signal),
    staleTime: 600_000,
    retry: false,
  });
}

export function useFormulaCatalogue(profile: FormulaProfile) {
  return useQuery({
    ...catalogueOptions(profile),
    select: (catalogue) => catalogue.functions,
  });
}

export function useFormulaProfileAvailability() {
  return useQuery({
    ...catalogueOptions(QUANTLAB_PROFILE),
    select: (catalogue) => catalogue.profileConfirmed,
    refetchOnWindowFocus: 'always',
  });
}

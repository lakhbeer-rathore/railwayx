import { useEffect, useState } from 'react';
import { get } from '../services/api.js';

export function useResource(path, token, revision = 0) {
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    get(path, { token, signal: controller.signal })
      .then(data => setState({ path, token, revision, data }))
      .catch(error => {
        if (!controller.signal.aborted) setState({ path, token, revision, error });
      });
    return () => controller.abort();
  }, [path, token, revision]);
  if (!path) return {};
  return state?.path === path && state?.token === token && state?.revision === revision
    ? state : { loading: true };
}

// Deprecated location — unified onto the single primary Axios client in
// `src/api/client.js`. Keeping one instance means every request shares the same
// interceptor stack: cookie + Bearer auth, CSRF double-submit header, and the
// single-flight silent token refresh (critical now that access tokens are
// short-lived). This file remains only as a backwards-compatible re-export for
// the many components that still `import api from '../utils/api'`.
import api, { unwrap, readCookie, TOKEN_KEY, USER_KEY, setUnauthorizedHandler } from '../api/client';

export default api;
export { api, unwrap, readCookie, TOKEN_KEY, USER_KEY, setUnauthorizedHandler };

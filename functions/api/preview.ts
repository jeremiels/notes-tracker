// Cloudflare Pages Function: GET /api/preview?url=… returns a link's title, image
// and description (see src/veille/server.ts). Deployed with the site, nothing to configure.
import { previewResponse } from '../../src/veille/server';

export const onRequestGet = ({ request }: { request: Request }) => previewResponse(request.url);

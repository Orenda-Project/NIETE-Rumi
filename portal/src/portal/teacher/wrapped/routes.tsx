import type { TeacherRoute } from '../routes';
import { lazyPage as page } from '@/lib/lazyPage';
import { WRAPPED_PATH } from './paths';

/** Taleemabad Wrapped (dark unless portal_teacher_wrapped: off, the page sends her back to Home). */
const WrappedPage = page(() => import('./WrappedPage').then((m) => ({ default: m.WrappedPage })));

const routes: TeacherRoute[] = [{ path: WRAPPED_PATH, element: <WrappedPage /> }];
export default routes;

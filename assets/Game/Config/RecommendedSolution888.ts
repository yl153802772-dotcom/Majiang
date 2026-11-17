/**
 * 固定关 888 的推荐操作顺序转录。
 * 只记录 MVP_FINAL §7.3 的 BlockID 数据，不包含胜负判定、不强制通关，也不代表本批已验证其可解性。
 * 逐步可解性由当前v4会话和引擎实际回归验证。
 */

import type { BlockID } from '../Domain/BlockTypes';


/** v4几何遮挡：先拿直接上盖B26/B28/B32，腾出B25/B27/B30/B31；不绕过canSelect。 */
export const RECOMMENDED_SOLUTION_888:readonly BlockID[]=[
 'B01','B02','B03','B04','B05','B06','B07','B08','B09','B10',
 'B21','B22','B23','B24','B26','B25','B28','B27','B32','B31','B30','B29',
];

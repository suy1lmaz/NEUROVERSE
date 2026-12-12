/** Shared geometry constants for the synapse scene (≈ 67 nm per scene unit). */
export const PRE_Y = 1.3; // presynaptic active-zone membrane (outer leaflet)
export const POST_Y = -1.3; // postsynaptic membrane (outer leaflet)
export const AZ_R = 3.2;
export const LEAF = 0.22; // leaflet separation (bilayer)
export const NM_PER_UNIT = 67;

/** Hover text shared by the synapse 3D view and its DOM tooltip. */
export const synHover: { current: string | null } = { current: null };

export type SynCam = 'overview' | 'activezone' | 'cleft' | 'post' | 'context';

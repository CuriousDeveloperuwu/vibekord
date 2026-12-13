import { validateProfile, type TEqProfile } from '@sharkord/shared';

const STORAGE = 'vibekord.vocal-eq-profiles.v1';
export const loadLocalEqProfiles = (): TEqProfile[] => {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(STORAGE) ?? '[]');
    if (!Array.isArray(data)) return [];
    return data.slice(0, 50).flatMap((profile) => {
      try {
        return [validateProfile(profile)];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
};
export const saveLocalEqProfiles = (profiles: TEqProfile[]) => {
  localStorage.setItem(STORAGE, JSON.stringify(profiles));
};

// Серверийн нийтийн API (server-only).
export {
  type BranchRow,
  type Device,
  getBranch,
  listBranches,
  listDevices,
  listRegions,
  myPermissionsAt,
  type Region,
} from './server/queries';

import { apiClient } from './client';
import type { IssuedTempPassword, TempPasswordDelivery } from './users';

// ── Enums ──────────────────────────────────────────────────────────────────────
export type DocumentType = 'CI' | 'RUC' | 'PASSPORT';
export type Gender = 'MASCULINO' | 'FEMENINO';
export type MaritalStatus = 'SINGLE' | 'MARRIED' | 'DIVORCED' | 'WIDOWED' | 'OTHER';
export type ContractType = 'PERMANENT' | 'TEMPORARY' | 'PART_TIME' | 'CONTRACTOR';
export type PaymentMethod = 'BANK_TRANSFER' | 'CASH';
export type PayrollStatus = 'PENDING' | 'PROCESSED' | 'PAID';
export type LeaveType = 'VACATION' | 'SICK' | 'MATERNITY' | 'PATERNITY' | 'PERSONAL' | 'OTHER';
export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

// ── Types ──────────────────────────────────────────────────────────────────────
export interface Leave {
  id: string;
  employeeId: string;
  type: LeaveType;
  status: LeaveStatus;
  startDate: string;
  endDate: string;
  days: number;
  notes?: string | null;
  approvedAt?: string | null;
  createdAt: string;
  employee: { id: string; firstName: string; lastName: string; employeeNumber: number };
  approvedBy?: { id: string; firstName: string; lastName: string } | null;
}

export interface CreateLeavePayload {
  employeeId: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  notes?: string;
}

export interface LeaveBalance {
  employeeId: string;
  year: number;
  entitled: number;
  taken: number;
  pending: number;
  available: number;
}

export interface Employee {
  id: string;
  employeeNumber: number;
  employeeCode?: string | null;
  firstName: string;
  lastName: string;
  documentType: DocumentType;
  documentNumber: string;
  ci?: string | null;
  ipsNumber?: string | null;
  ruc?: string | null;
  birthDate: string;
  gender?: Gender | null;
  nationality?: string | null;
  maritalStatus?: MaritalStatus | null;
  phone?: string | null;
  mobilePhone?: string | null;
  address?: string | null;
  city?: string | null;
  emergencyContactName?: string | null;
  hireDate: string;
  contractType: ContractType;
  isCourier: boolean;
  baseSalary: string;
  paymentMethod: PaymentMethod;
  bankName?: string | null;
  bankAccount?: string | null;
  isActive: boolean;
  terminationDate?: string | null;
  area?: { id: string; name: string } | null;
  position?: { id: string; name: string } | null;
  manager?: { id: string; firstName: string; lastName: string } | null;
  branch?: { id: string; name: string } | null;
  user?: { id: string; email: string; status: string; mustChangePassword: boolean } | null;
}

export interface CreateEmployeePayload {
  firstName: string;
  lastName: string;
  documentType: DocumentType;
  documentNumber: string;
  birthDate: string;
  hireDate: string;
  baseSalary: number;
  gender?: Gender;
  maritalStatus?: MaritalStatus;
  contractType?: ContractType;
  isCourier?: boolean;
  paymentMethod?: PaymentMethod;
  nationality?: string;
  phone?: string;
  mobilePhone?: string;
  address?: string;
  city?: string;
  areaId?: string;
  positionId?: string;
  managerId?: string;
  branchId?: string;
  email?: string;
  bankName?: string;
  bankAccount?: string;
}

export interface Area {
  id: string;
  name: string;
  parentId?: string | null;
  isActive: boolean;
}

export interface Position {
  id: string;
  name: string;
  isActive: boolean;
  area?: { id: string; name: string } | null;
  role?: { id: string; name: string } | null;
}

export interface PayrollConfig {
  id?: string;
  tenantId?: string;
  minimumWage: string;
  ipsEmployeeRate: string;
  ipsEmployerRate: string;
}

export interface PayrollConfigPayload {
  minimumWage: number;
  ipsEmployeeRate: number;
  ipsEmployerRate: number;
}

export interface PayrollRecord {
  id: string;
  period: string;
  status: PayrollStatus;
  totalGross: string;
  totalNet: string;
  totalIpsEmployee: string;
  totalIpsEmployer: string;
  totalAguinaldo: string;
  createdAt: string;
  items?: PayrollRecordItem[];
}

export interface PayrollRecordItem {
  id: string;
  grossSalary: string;
  aguinaldo: string;
  ipsEmployee: string;
  ipsEmployer: string;
  netSalary: string;
  employee: {
    id: string;
    firstName: string;
    lastName: string;
    employeeNumber: number;
  };
}

// ── API ────────────────────────────────────────────────────────────────────────
export interface CreatedEmployee {
  employee: Employee;
  /** Solo si se creó una cuenta de usuario. */
  tempPassword?: string;
  emailDelivery?: TempPasswordDelivery;
  /** La cuenta quedó sin el rol del cargo: quien la creó no puede otorgarlo. */
  rolePending: boolean;
}

export const hrApi = {
  // Employees
  listEmployees: (): Promise<Employee[]> =>
    apiClient.get('/hr/employees').then((r) => r.data),

  getEmployee: (id: string): Promise<Employee> =>
    apiClient.get(`/hr/employees/${id}`).then((r) => r.data),

  createEmployee: (dto: CreateEmployeePayload): Promise<CreatedEmployee> =>
    apiClient.post('/hr/employees', dto).then((r) => r.data),

  updateEmployee: (id: string, dto: Partial<CreateEmployeePayload>): Promise<Employee> =>
    apiClient.patch(`/hr/employees/${id}`, dto).then((r) => r.data),

  terminateEmployee: (id: string, terminationDate?: string): Promise<Employee> =>
    apiClient.post(`/hr/employees/${id}/terminate`, { terminationDate }).then((r) => r.data),

  resetEmployeePassword: (id: string): Promise<IssuedTempPassword> =>
    apiClient.post(`/hr/employees/${id}/reset-password`).then((r) => r.data),

  linkUser: (id: string, email: string): Promise<Employee> =>
    apiClient.post(`/hr/employees/${id}/link-user`, { email }).then((r) => r.data),

  // Areas
  listAreas: (): Promise<Area[]> =>
    apiClient.get('/hr/areas').then((r) => r.data),

  createArea: (dto: { name: string; parentId?: string }): Promise<Area> =>
    apiClient.post('/hr/areas', dto).then((r) => r.data),

  updateArea: (id: string, dto: Partial<{ name: string; isActive: boolean }>): Promise<Area> =>
    apiClient.patch(`/hr/areas/${id}`, dto).then((r) => r.data),

  // Positions
  listPositions: (): Promise<Position[]> =>
    apiClient.get('/hr/positions').then((r) => r.data),

  createPosition: (dto: { name: string; areaId?: string; roleId?: string }): Promise<Position> =>
    apiClient.post('/hr/positions', dto).then((r) => r.data),

  updatePosition: (id: string, dto: Partial<{ name: string; isActive: boolean; areaId: string | null; roleId: string | null }>): Promise<Position> =>
    apiClient.patch(`/hr/positions/${id}`, dto).then((r) => r.data),

  // Payroll config
  getPayrollConfig: (): Promise<PayrollConfig | null> =>
    apiClient.get('/hr/payroll/config').then((r) => r.data),

  updatePayrollConfig: (dto: Partial<PayrollConfigPayload>): Promise<PayrollConfig> =>
    apiClient.put('/hr/payroll/config', dto).then((r) => r.data),

  // Payroll records
  listPayrollRecords: (): Promise<PayrollRecord[]> =>
    apiClient.get('/hr/payroll/records').then((r) => r.data),

  getPayrollRecord: (id: string): Promise<PayrollRecord> =>
    apiClient.get(`/hr/payroll/records/${id}`).then((r) => r.data),

  runPayroll: (period: string): Promise<PayrollRecord> =>
    apiClient.post('/hr/payroll/records/run', { period }).then((r) => r.data),

  markPaid: (id: string): Promise<PayrollRecord> =>
    apiClient.post(`/hr/payroll/records/${id}/pay`).then((r) => r.data),

  // ── Licencias ──
  listLeaves: (filters: { employeeId?: string; status?: LeaveStatus; year?: number } = {}): Promise<Leave[]> =>
    apiClient.get('/hr/leaves', { params: filters }).then((r) => r.data),

  requestLeave: (payload: CreateLeavePayload): Promise<Leave> =>
    apiClient.post('/hr/leaves', payload).then((r) => r.data),

  approveLeave: (id: string): Promise<Leave> =>
    apiClient.patch(`/hr/leaves/${id}/approve`).then((r) => r.data),

  rejectLeave: (id: string, reason?: string): Promise<Leave> =>
    apiClient.patch(`/hr/leaves/${id}/reject`, { reason }).then((r) => r.data),

  cancelLeave: (id: string): Promise<Leave> =>
    apiClient.patch(`/hr/leaves/${id}/cancel`).then((r) => r.data),

  getLeaveBalance: (employeeId: string, year: number): Promise<LeaveBalance> =>
    apiClient.get(`/hr/employees/${employeeId}/leave-balance`, { params: { year } }).then((r) => r.data),

  setLeaveBalance: (employeeId: string, year: number, entitled: number): Promise<LeaveBalance> =>
    apiClient.put(`/hr/employees/${employeeId}/leave-balance`, { year, entitled }).then((r) => r.data),
};

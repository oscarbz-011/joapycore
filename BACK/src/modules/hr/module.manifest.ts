import { defineModule } from '../../common/modules/module-manifest';

export const hrManifest = defineModule({
  key: 'hr',
  kind: 'addon',
  displayName: 'Recursos Humanos',
  description: 'Empleados, licencias y procesamiento de nómina',
  icon: 'Users',
  isStable: true,
  category: 'Recursos Humanos',
  depends: [],
  owns: [
    'Area',
    'Position',
    'Employee',
    'EmploymentPeriod',
    'Leave',
    'LeaveBalance',
    'PayrollConfig',
    'PayrollRecord',
    'PayrollRecordItem',
  ],
});

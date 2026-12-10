import { 
  OrganizationInfo, 
  DepartmentItem, 
  JobPositionItem, 
  JobActivityItem, 
  SimilarExposureGroupItem, 
  HraWorkflowCase,
  HarmfulAgentItem,
  JhaFormRecord
} from '../types';
import { apiFetch } from './authService';

export async function fetchOrganization(): Promise<OrganizationInfo> {
  const res = await apiFetch('/api/org/info');
  if (!res.ok) throw new Error('خطا در دریافت اطلاعات سازمان');
  return res.json();
}

export async function updateOrganization(data: Partial<OrganizationInfo>): Promise<OrganizationInfo> {
  const res = await apiFetch('/api/org/info', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) throw new Error('خطا در ویرایش سازمان');
  const json = await res.json();
  return json.organization;
}

export async function fetchDepartments(): Promise<DepartmentItem[]> {
  const res = await apiFetch('/api/org/departments');
  if (!res.ok) throw new Error('خطا در دریافت لیست واحدها');
  return res.json();
}

export async function createDepartment(data: Partial<DepartmentItem>): Promise<DepartmentItem> {
  const res = await apiFetch('/api/org/departments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ایجاد واحد');
  }
  const json = await res.json();
  return json.department;
}

export async function updateDepartment(id: string, data: Partial<DepartmentItem>): Promise<DepartmentItem> {
  const res = await apiFetch(`/api/org/departments/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ویرایش واحد');
  }
  const json = await res.json();
  return json.department;
}

export async function deleteDepartment(id: string): Promise<void> {
  const res = await apiFetch(`/api/org/departments/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در حذف واحد');
  }
}

export async function fetchJobs(): Promise<JobPositionItem[]> {
  const res = await apiFetch('/api/org/jobs');
  if (!res.ok) throw new Error('خطا در دریافت لیست مشاغل');
  return res.json();
}

export async function createJob(data: Partial<JobPositionItem>): Promise<JobPositionItem> {
  const res = await apiFetch('/api/org/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ثبت شغل');
  }
  const json = await res.json();
  return json.job;
}

export async function updateJob(id: string, data: Partial<JobPositionItem>): Promise<JobPositionItem> {
  const res = await apiFetch(`/api/org/jobs/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ویرایش شغل');
  }
  const json = await res.json();
  return json.job;
}

export async function deleteJob(id: string): Promise<void> {
  const res = await apiFetch(`/api/org/jobs/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در حذف شغل');
  }
}

export async function fetchActivities(): Promise<JobActivityItem[]> {
  const res = await apiFetch('/api/org/activities');
  if (!res.ok) throw new Error('خطا در دریافت فعالیت‌ها');
  return res.json();
}

export async function createActivity(data: Partial<JobActivityItem>): Promise<JobActivityItem> {
  const res = await apiFetch('/api/org/activities', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ثبت فعالیت');
  }
  const json = await res.json();
  return json.activity;
}

export async function updateActivity(id: string, data: Partial<JobActivityItem>): Promise<JobActivityItem> {
  const res = await apiFetch(`/api/org/activities/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ویرایش وظیفه / فعالیت');
  }
  const json = await res.json();
  return json.activity;
}

export async function deleteActivity(id: string): Promise<void> {
  const res = await apiFetch(`/api/org/activities/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در حذف فعالیت');
  }
}

// =========================================================================
// 5-CATEGORY HARMFUL AGENTS REGISTRY
// =========================================================================
export async function fetchHarmfulAgents(): Promise<HarmfulAgentItem[]> {
  const res = await apiFetch('/api/harmful-agents');
  if (!res.ok) throw new Error('خطا در دریافت لیست عوامل زیان‌آور');
  return res.json();
}

export async function createHarmfulAgent(data: Partial<HarmfulAgentItem>): Promise<HarmfulAgentItem> {
  const res = await apiFetch('/api/harmful-agents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ثبت عامل زیان‌آور جدید');
  }
  const json = await res.json();
  return json.agent;
}

export async function updateHarmfulAgent(id: string, data: Partial<HarmfulAgentItem>): Promise<HarmfulAgentItem> {
  const res = await apiFetch(`/api/harmful-agents/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ویرایش عامل زیان‌آور');
  }
  const json = await res.json();
  return json.agent;
}

export async function deleteHarmfulAgent(id: string): Promise<void> {
  const res = await apiFetch(`/api/harmful-agents/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در حذف عامل زیان‌آور');
  }
}

// =========================================================================
// JOB HAZARD ANALYSIS (JHA) FORMS
// =========================================================================
export async function fetchJhaForms(): Promise<JhaFormRecord[]> {
  const res = await apiFetch('/api/jha-forms');
  if (!res.ok) throw new Error('خطا در دریافت فرم‌های JHA');
  return res.json();
}

export async function createJhaForm(data: Partial<JhaFormRecord>): Promise<JhaFormRecord> {
  const res = await apiFetch('/api/jha-forms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ثبت فرم JHA');
  }
  const json = await res.json();
  return json.jhaForm;
}

export async function updateJhaForm(id: string, data: Partial<JhaFormRecord>): Promise<JhaFormRecord> {
  const res = await apiFetch(`/api/jha-forms/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ویرایش فرم JHA');
  }
  const json = await res.json();
  return json.jhaForm;
}

export async function deleteJhaForm(id: string): Promise<void> {
  const res = await apiFetch(`/api/jha-forms/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در حذف فرم JHA');
  }
}

export async function fetchSegs(): Promise<SimilarExposureGroupItem[]> {
  const res = await apiFetch('/api/org/segs');
  if (!res.ok) throw new Error('خطا در دریافت گروه‌های مواجهه مشابه (SEG)');
  return res.json();
}

export async function createSeg(data: Partial<SimilarExposureGroupItem>): Promise<SimilarExposureGroupItem> {
  const res = await apiFetch('/api/org/segs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ثبت SEG');
  }
  const json = await res.json();
  return json.seg;
}

export async function updateSeg(id: string, data: Partial<SimilarExposureGroupItem>): Promise<SimilarExposureGroupItem> {
  const res = await apiFetch(`/api/org/segs/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ویرایش SEG');
  }
  const json = await res.json();
  return json.seg;
}

export async function deleteSeg(id: string): Promise<void> {
  const res = await apiFetch(`/api/org/segs/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در حذف SEG');
  }
}

export async function fetchWorkflowCases(): Promise<HraWorkflowCase[]> {
  const res = await apiFetch('/api/workflow/cases');
  if (!res.ok) throw new Error('خطا در دریافت پرونده‌های فلوچارت');
  return res.json();
}

export async function fetchWorkflowCaseById(id: string): Promise<HraWorkflowCase> {
  const res = await apiFetch(`/api/workflow/cases/${id}`);
  if (!res.ok) throw new Error('خطا در دریافت پرونده');
  return res.json();
}

export async function createWorkflowCase(data: Partial<HraWorkflowCase>): Promise<HraWorkflowCase> {
  const res = await apiFetch('/api/workflow/cases', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ایجاد پرونده فلوچارت');
  }
  const json = await res.json();
  return json.workflowCase;
}

export async function updateWorkflowCase(id: string, data: Partial<HraWorkflowCase>): Promise<HraWorkflowCase> {
  const res = await apiFetch(`/api/workflow/cases/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ویرایش پرونده فلوچارت');
  }
  const json = await res.json();
  return json.workflowCase;
}

export async function deleteWorkflowCase(id: string): Promise<void> {
  const res = await apiFetch(`/api/workflow/cases/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در حذف پرونده');
  }
}

export async function triggerCaseAiRecommendation(id: string): Promise<{ workflowCase: HraWorkflowCase; recommendation: any }> {
  const res = await apiFetch(`/api/workflow/cases/${id}/ai-recommend`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در استنتاج هوش مصنوعی');
  }
  return res.json();
}

// Multi-Company / Organizations Endpoints (PostgreSQL local)
export async function fetchOrganizations(): Promise<OrganizationInfo[]> {
  const res = await apiFetch('/api/organizations');
  if (!res.ok) throw new Error('خطا در دریافت لیست شرکت‌ها');
  return res.json();
}

export async function saveOrganizationApi(data: Partial<OrganizationInfo>): Promise<OrganizationInfo> {
  const res = await apiFetch('/api/organizations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در ذخیره‌سازی شرکت در پایگاه داده PostgreSQL');
  }
  const json = await res.json();
  return json.organization;
}

export async function setDefaultOrganizationApi(id: string): Promise<OrganizationInfo> {
  const res = await apiFetch(`/api/organizations/${id}/set-default`, {
    method: 'POST'
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در تعیین شرکت پیش‌فرض');
  }
  const json = await res.json();
  return json.organization;
}

export async function deleteOrganizationApi(id: string): Promise<void> {
  const res = await apiFetch(`/api/organizations/${id}`, {
    method: 'DELETE'
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'خطا در حذف شرکت');
  }
}

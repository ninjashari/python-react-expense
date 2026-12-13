import axios from 'axios';
import {
  Account,
  Payee,
  Category,
  Transaction,
  CreateAccountDto,
  CreatePayeeDto,
  CreateCategoryDto,
  CreateTransactionDto,
  RewardPointRedemption,
  CreateRewardPointRedemptionDto,
  RewardPointBonus,
  CreateRewardPointBonusDto,
  RewardPointsSummaryItem,
  RewardPointHistoryItem,
  InvestmentsSummary,
  InvestmentHolding,
  InvestmentHoldingInput,
  HoldingLinkPreview,
  InvestmentsFilterParams,
} from '../types';

const API_BASE_URL = process.env.REACT_APP_API_BASE_URL || 'http://localhost:8000/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
});

// Add request interceptor to include auth token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Add response interceptor to handle auth errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    // Handle authentication errors
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/';
      return Promise.reject(new Error('Session expired. Please login again.'));
    }
    
    // Handle common HTTP errors with user-friendly messages
    if (error.response?.status === 403) {
      return Promise.reject(new Error('You do not have permission to perform this action.'));
    }
    
    if (error.response?.status === 404) {
      return Promise.reject(new Error('The requested resource was not found.'));
    }
    
    if (error.response?.status === 422) {
      // Validation errors
      const detail = error.response?.data?.detail;
      if (Array.isArray(detail)) {
        const messages = detail.map((err: any) => `${err.loc?.join(' → ') || 'Field'}: ${err.msg}`);
        return Promise.reject(new Error(`Validation error: ${messages.join(', ')}`));
      }
      return Promise.reject(new Error(detail || 'Validation error. Please check your input.'));
    }
    
    if (error.response?.status === 429) {
      return Promise.reject(new Error('Too many requests. Please wait a moment and try again.'));
    }
    
    if (error.response?.status >= 500) {
      return Promise.reject(new Error('Server error. Please try again later.'));
    }
    
    // Return specific error message if available
    if (error.response?.data?.detail) {
      return Promise.reject(new Error(error.response.data.detail));
    }
    
    // Network error or CORS error
    if (!error.response) {
      if (error.code === 'ERR_NETWORK') {
        return Promise.reject(new Error('Network error or CORS issue. Please check your internet connection and ensure the API server is running.'));
      }
      return Promise.reject(new Error('Network error. Please check your internet connection.'));
    }
    
    // Generic error
    return Promise.reject(new Error('An unexpected error occurred. Please try again.'));
  }
);

// Accounts API
export const accountsApi = {
  getAll: (): Promise<Account[]> => api.get('/accounts').then(res => res.data),
  getById: (id: string): Promise<Account> => api.get(`/accounts/${id}`).then(res => res.data),
  create: (data: CreateAccountDto): Promise<Account> => api.post('/accounts', data).then(res => res.data),
  update: (id: string, data: Partial<CreateAccountDto>): Promise<Account> => 
    api.put(`/accounts/${id}`, data).then(res => res.data),
  delete: (id: string): Promise<void> => api.delete(`/accounts/${id}`).then(res => res.data),
  recalculateBalances: (): Promise<any> => api.post('/accounts/recalculate-balances').then(res => res.data),
  exportToExcel: (): Promise<any> => api.get('/accounts/export', { 
    responseType: 'blob' 
  }).then(res => res),
  import: (formData: FormData): Promise<any> => 
    api.post('/accounts/import', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data),
};

// Payees API
export const payeesApi = {
  getAll: (search?: string): Promise<Payee[]> => 
    api.get('/payees', { params: { search } }).then(res => res.data),
  getById: (id: string): Promise<Payee> => api.get(`/payees/${id}`).then(res => res.data),
  create: (data: CreatePayeeDto): Promise<Payee> => api.post('/payees', data).then(res => res.data),
  update: (id: string, data: Partial<CreatePayeeDto>): Promise<Payee> => 
    api.put(`/payees/${id}`, data).then(res => res.data),
  delete: (id: string): Promise<void> => api.delete(`/payees/${id}`).then(res => res.data),
  reassignColors: (): Promise<any> => api.post('/payees/reassign-colors').then(res => res.data),
  deleteUnused: (): Promise<any> => api.delete('/payees/unused').then(res => res.data),
  exportToExcel: (): Promise<any> => api.get('/payees/export', { 
    responseType: 'blob' 
  }).then(res => res),
  import: (formData: FormData): Promise<any> => 
    api.post('/payees/import', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data),
};

// Categories API
export const categoriesApi = {
  getAll: (search?: string): Promise<Category[]> => 
    api.get('/categories', { params: { search } }).then(res => res.data),
  getById: (id: string): Promise<Category> => api.get(`/categories/${id}`).then(res => res.data),
  create: (data: CreateCategoryDto): Promise<Category> => api.post('/categories', data).then(res => res.data),
  update: (id: string, data: Partial<CreateCategoryDto>): Promise<Category> => 
    api.put(`/categories/${id}`, data).then(res => res.data),
  delete: (id: string): Promise<void> => api.delete(`/categories/${id}`).then(res => res.data),
  reassignColors: (): Promise<any> => api.post('/categories/reassign-colors').then(res => res.data),
  deleteUnused: (): Promise<any> => api.delete('/categories/unused').then(res => res.data),
  exportToExcel: (): Promise<any> => api.get('/categories/export', { 
    responseType: 'blob' 
  }).then(res => res),
  import: (formData: FormData): Promise<any> => 
    api.post('/categories/import', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data),
};

// Transactions API
export const transactionsApi = {
  getAll: (params?: {
    page?: number;
    size?: number;
    account_ids?: string;
    category_ids?: string;
    payee_ids?: string;
    transaction_type?: string;
    start_date?: string;
    end_date?: string;
    description?: string;
    sort_by?: string;
    sort_order?: string;
  }, signal?: AbortSignal) => api.get('/transactions', { params, signal }).then(res => res.data),
  getSummary: (params?: {
    account_ids?: string;
    category_ids?: string;
    payee_ids?: string;
    transaction_type?: string;
    start_date?: string;
    end_date?: string;
  }): Promise<any> => api.get('/transactions/summary', { params }).then(res => res.data),
  getById: (id: string): Promise<Transaction> => api.get(`/transactions/${id}`).then(res => res.data),
  create: (data: CreateTransactionDto): Promise<Transaction> => 
    api.post('/transactions', data).then(res => res.data),
  update: (id: string, data: Partial<CreateTransactionDto>): Promise<Transaction> => 
    api.put(`/transactions/${id}`, data).then(res => res.data),
  bulkUpdate: (transaction_ids: string[], updates: any): Promise<any> => 
    api.put('/transactions/bulk', { transaction_ids, updates }).then(res => res.data),
  delete: (id: string): Promise<void> => api.delete(`/transactions/${id}`).then(res => res.data),
  recalculateAccountBalances: (accountId: string): Promise<any> => 
    api.post(`/transactions/recalculate-balances/${accountId}`).then(res => res.data),
  cleanupDescriptions: (filters?: any): Promise<any> => 
    api.post('/transactions/cleanup-descriptions', filters || {}).then(res => res.data),
  clearFields: (filters?: any): Promise<any> => 
    api.post('/transactions/clear-fields', filters || {}).then(res => res.data),
  exportToExcel: (params?: {
    account_ids?: string;
    category_ids?: string;
    payee_ids?: string;
    transaction_type?: string;
    start_date?: string;
    end_date?: string;
  }) => api.get('/transactions/export', { 
    params, 
    responseType: 'blob' 
  }).then(res => res),
  bulkReassign: (transaction_ids: string[]): Promise<any> =>
    api.post('/transactions/bulk-reassign', transaction_ids).then(res => res.data),
  getByCategory: (params?: {
    start_date?: string;
    end_date?: string;
    account_ids?: string;
    use_all_data?: boolean;
  }): Promise<any> => api.get('/transactions/reports/by-category', { params }).then(res => res.data),
  getByPayee: (params?: {
    start_date?: string;
    end_date?: string;
    account_ids?: string;
    use_all_data?: boolean;
  }): Promise<any> => api.get('/transactions/reports/by-payee', { params }).then(res => res.data),
  getByAccount: (params?: {
    start_date?: string;
    end_date?: string;
    use_all_data?: boolean;
  }): Promise<any> => api.get('/transactions/reports/by-account', { params }).then(res => res.data),
  getMonthlyTrend: (params?: {
    months?: number;
    account_ids?: string;
    use_all_data?: boolean;
  }): Promise<any> => api.get('/transactions/reports/monthly-trend', { params }).then(res => res.data),
  getComprehensiveAnalysis: (): Promise<any> =>
    api.get('/transactions/reports/comprehensive-analysis').then(res => res.data),
  retrainModels: (): Promise<any> =>
    api.post('/transactions/reports/retrain-models').then(res => res.data),
  getPredictionInsights: (months_ahead?: number): Promise<any> =>
    api.get('/transactions/reports/prediction-insights', {
      params: { months_ahead: months_ahead || 3 }
    }).then(res => res.data),
};


// Import API
export const importApi = {
  importCsv: (formData: FormData): Promise<any> => 
    api.post('/import/csv', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data),
  
  importExcel: (formData: FormData): Promise<any> => 
    api.post('/import/excel', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data),
  
  importPdfOcr: (formData: FormData): Promise<any> => 
    api.post('/import/pdf-ocr', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data),
  
  // PDF LLM Import APIs
  getPdfLlmStatus: (): Promise<any> => 
    api.get('/import/pdf-llm/status').then(res => res.data),
  
  previewPdfLlm: (formData: FormData): Promise<any> => 
    api.post('/import/pdf-llm/preview', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data),
  
  importPdfLlm: (formData: FormData): Promise<any> => 
    api.post('/import/pdf-llm', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data),

  // XLS LLM Import APIs
  getXlsLlmStatus: (): Promise<any> => 
    api.get('/import/xls-llm/status').then(res => res.data),
  
  previewXlsLlm: (formData: FormData): Promise<any> => 
    api.post('/import/xls-llm/preview', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data),
  
  importXlsLlm: (formData: FormData): Promise<any> => 
    api.post('/import/xls-llm', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data),
  
  getColumnMapping: (formData: FormData, fileType: string): Promise<any> => 
    api.post(`/import/column-mapping/${fileType}`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data),
  
  // Batch import pre-processed transactions
  importTransactionsBatch: (transactionsData: any[], accountId: string): Promise<any> => 
    api.post('/import/transactions/batch', { 
      transactions_data: transactionsData, 
      account_id: accountId 
    }).then(res => res.data),
};

export const rewardPointsApi = {
  getAll: (): Promise<RewardPointRedemption[]> =>
    api.get('/reward-points/').then(res => res.data),

  getSummary: (): Promise<{ items: RewardPointsSummaryItem[] }> =>
    api.get('/reward-points/summary').then(res => res.data),

  create: (data: CreateRewardPointRedemptionDto): Promise<RewardPointRedemption> =>
    api.post('/reward-points/', data).then(res => res.data),

  update: (id: string, data: Partial<CreateRewardPointRedemptionDto>): Promise<RewardPointRedemption> =>
    api.put(`/reward-points/${id}`, data).then(res => res.data),

  delete: (id: string): Promise<void> =>
    api.delete(`/reward-points/${id}`).then(res => res.data),

  getHistory: (accountId?: string): Promise<RewardPointHistoryItem[]> =>
    api.get('/reward-points/history', {
      params: accountId ? { account_id: accountId } : undefined,
    }).then(res => res.data),

  getAllBonuses: (): Promise<RewardPointBonus[]> =>
    api.get('/reward-points/bonuses').then(res => res.data),

  createBonus: (data: CreateRewardPointBonusDto): Promise<RewardPointBonus> =>
    api.post('/reward-points/bonuses', data).then(res => res.data),

  updateBonus: (id: string, data: Partial<CreateRewardPointBonusDto>): Promise<RewardPointBonus> =>
    api.put(`/reward-points/bonuses/${id}`, data).then(res => res.data),

  deleteBonus: (id: string): Promise<void> =>
    api.delete(`/reward-points/bonuses/${id}`).then(res => res.data),

  exportToExcel: (): Promise<any> =>
    api.get('/reward-points/export', { responseType: 'blob' }).then(res => res),

  import: (formData: FormData): Promise<any> =>
    api.post('/reward-points/import', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data),
};

export const investmentsApi = {
  getSummary: (params?: InvestmentsFilterParams): Promise<InvestmentsSummary> =>
    api.get('/investments/summary', { params }).then(res => res.data),
  createHolding: (data: InvestmentHoldingInput): Promise<InvestmentHolding> =>
    api.post('/investments/holdings', data).then(res => res.data),
  updateHolding: (id: string, data: InvestmentHoldingInput): Promise<InvestmentHolding> =>
    api.put(`/investments/holdings/${id}`, data).then(res => res.data),
  deleteHolding: (id: string): Promise<void> =>
    api.delete(`/investments/holdings/${id}`).then(res => res.data),
  previewHoldingLinks: (data: { funding_account_id: string; link_pattern?: string | null; link_any_account?: boolean; start_date?: string | null }): Promise<HoldingLinkPreview> =>
    api.post('/investments/holdings/preview-links', data).then(res => res.data),
};

export interface CityPeriod { key: string; city: string; start: string; end: string; months: number; rent_paid_by_others: number }
export interface CityBucket {
  name: string;
  group: 'core' | 'other' | 'excluded';
  totals: Record<string, number>;
  monthly: Record<string, number>;
  categories: { name: string; totals: Record<string, number> }[];
}
export interface CityComparison {
  periods: CityPeriod[];
  buckets: CityBucket[];
  core: Record<string, { total: number; monthly: number }>;
  all_spend: Record<string, { total: number; monthly: number }>;
  salary: Record<string, { total: number; monthly: number }>;
  car_emi: number;
  monthly: { month: string; period: string | null; core: number; total: number; rent: number }[];
}
export interface CityComparisonParams {
  city_a?: string; a_start?: string; a_end?: string;
  city_b?: string; b_start?: string; b_end?: string;
  a_rent_by_others?: number; b_rent_by_others?: number;
  car_emi?: number;
}
export const reportsApi = {
  getCityComparison: (params?: CityComparisonParams): Promise<CityComparison> =>
    api.get('/reports/city-comparison', { params }).then(res => res.data),
};

export default api;

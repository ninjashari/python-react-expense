export interface Account {
  id: string;
  name: string;
  type: 'checking' | 'savings' | 'credit' | 'cash' | 'investment' | 'ppf';
  balance: number;
  opening_date: string;
  
  // Account details
  account_number?: string;
  
  // Card details
  card_number?: string;  // Last 4 digits only for security
  card_expiry_month?: number;  // 1-12
  card_expiry_year?: number;   // YYYY format
  
  // Credit card specific fields
  credit_limit?: number;
  bill_generation_date?: number;
  payment_due_date?: number;
  
  // PPF specific fields
  interest_rate?: number;  // Annual interest rate percentage
  
  // Account status: 'active', 'inactive', or 'closed'
  status: 'active' | 'inactive' | 'closed';
  
  created_at: string;
  updated_at?: string;
}

export interface Payee {
  id: string;
  name: string;
  color?: string;
  created_at: string;
  updated_at?: string;
}

export interface Category {
  id: string;
  name: string;
  color: string;
  is_investment: boolean;
  created_at: string;
  updated_at?: string;
}

export interface Transaction {
  id: string;
  date: string;
  amount: number;
  description?: string;
  type: 'income' | 'expense' | 'transfer';
  account_id: string;
  to_account_id?: string;
  payee_id?: string;
  category_id?: string;
  balance_after_transaction?: number;
  to_account_balance_after?: number;
  reward_points?: number;
  created_at: string;
  updated_at?: string;
  account?: Account;
  to_account?: Account;
  payee?: Payee;
  category?: Category;
}

export interface CreateAccountDto {
  name: string;
  type: Account['type'];
  balance?: number;
  opening_date: string;
  
  // Account details
  account_number?: string;
  
  // Card details
  card_number?: string;
  card_expiry_month?: number;
  card_expiry_year?: number;
  
  // Credit card specific fields
  credit_limit?: number;
  bill_generation_date?: number;
  payment_due_date?: number;
  
  // PPF specific fields
  interest_rate?: number;
  
  // Account status: 'active', 'inactive', or 'closed' (defaults to 'active')
  status?: 'active' | 'inactive' | 'closed';
}

export interface CreatePayeeDto {
  name: string;
  color?: string;
}

export interface CreateCategoryDto {
  name: string;
  color?: string;
  is_investment?: boolean;
}

export interface InvestmentAccountSummary {
  id: string;
  name: string;
  type: Account['type'];
  balance: number;
  interest_rate?: number;
  status: 'active' | 'inactive' | 'closed';
  opening_date?: string;
  net_invested: number;
  implied_gain_loss: number;
}

export interface GroupATotals {
  total_balance: number;
  total_net_invested: number;
  total_implied_gain_loss: number;
}

export interface GroupASummary {
  accounts: InvestmentAccountSummary[];
  totals: GroupATotals;
}

export interface InvestmentCategorySummary {
  id: string;
  name: string;
  color: string;
  period_invested: number;
  period_withdrawn: number;
  lifetime_invested: number;
  lifetime_withdrawn: number;
  transaction_count: number;
  // Running-principal replay results — always lifetime figures, unaffected by date range.
  running_principal: number;
  realized_gain_loss: number;
}

export interface GroupBAccountSummary {
  account_id: string;
  account_name: string;
  account_type: Account['type'];
  period_invested: number;
  period_withdrawn: number;
  lifetime_invested: number;
  lifetime_withdrawn: number;
  transaction_count: number;
}

export interface GroupBTotals {
  period_invested: number;
  period_withdrawn: number;
  period_net: number;
  lifetime_invested: number;
  lifetime_withdrawn: number;
  total_running_principal: number;
  total_realized_gain_loss: number;
}

export interface GroupBSummary {
  categories: InvestmentCategorySummary[];
  accounts: GroupBAccountSummary[];
  totals: GroupBTotals;
}

export type HoldingType =
  | 'ppf'
  | 'epf'
  | 'eps'
  | 'mutual_fund'
  | 'fixed_deposit'
  | 'recurring_deposit'
  | 'stocks'
  | 'insurance'
  | 'bonds'
  | 'other';

export interface InvestmentHoldingInput {
  name: string;
  holding_type: HoldingType;
  institution?: string | null;
  funding_account_id: string;
  link_pattern?: string | null;
  link_any_account?: boolean;
  tracked_account_id?: string | null;
  start_date?: string | null;
  invested_amount?: number | null;
  current_value?: number | null;
  current_value_as_of?: string | null;
  maturity_amount?: number | null;
  maturity_date?: string | null;
  installment_amount?: number | null;
  interest_rate?: number | null;
  status: 'active' | 'closed';
  notes?: string | null;
}

export interface InvestmentHolding extends InvestmentHoldingInput {
  id: string;
  funding_account_name: string;
  linked_transaction_count: number;
  total_invested: number;
  total_redeemed: number;
  net_invested: number;
  value: number;
  gain_loss: number;
  expected_maturity_gain?: number | null;
}

export interface HoldingsSummary {
  holdings: InvestmentHolding[];
  totals: {
    net_invested: number;
    value: number;
    gain_loss: number;
    expected_maturity_value: number;
  };
}

export interface HoldingLinkPreview {
  count: number;
  invested: number;
  redeemed: number;
  transactions: { id: string; date: string; type: string; amount: number; description?: string }[];
}

export interface InvestmentsSummary {
  group_a: GroupASummary;
  group_b: GroupBSummary;
  holdings?: HoldingsSummary;
  lifetime_profit_loss: number;
  currently_invested: number;
}

export interface InvestmentTimelineEvent {
  id: string;
  date: string;
  group: 'A' | 'B' | 'H';
  direction: 'invested' | 'withdrawn';
  amount: number;
  account_id: string;
  account_name: string;
  to_account_id?: string;
  to_account_name?: string;
  category_id?: string;
  category_name?: string;
  category_color?: string;
  running_principal_after?: number;
  realized_gain_loss_delta?: number;
  description?: string;
}

export interface InvestmentsTimeline {
  events: InvestmentTimelineEvent[];
  total_count: number;
}

export interface InvestmentsFilterParams {
  start_date?: string;
  end_date?: string;
  account_ids?: string;
  category_ids?: string;
  direction?: 'invested' | 'withdrawn' | 'both';
}

export interface CreateTransactionDto {
  date: string;
  amount: number;
  description?: string;
  type: Transaction['type'];
  account_id: string;
  to_account_id?: string;
  payee_id?: string;
  category_id?: string;
  reward_points?: number;
}

export interface RewardPointBonus {
  id: string;
  user_id: string;
  account_id: string;
  date: string;
  points: number;
  description?: string;
  source_file?: string;
  created_at: string;
  updated_at?: string;
  account?: Pick<Account, 'id' | 'name' | 'type'>;
}

export interface CreateRewardPointBonusDto {
  account_id: string;
  date: string;
  points: number;
  description?: string;
}

export interface RewardPointRedemption {
  id: string;
  user_id: string;
  account_id: string;
  date: string;
  points_used: number;
  description?: string;
  created_at: string;
  updated_at?: string;
  account?: Pick<Account, 'id' | 'name' | 'type'>;
}

export interface CreateRewardPointRedemptionDto {
  account_id: string;
  date: string;
  points_used: number;
  description?: string;
}

export interface RewardPointsSummaryItem {
  account_id: string;
  account_name: string;
  total_earned: number;
  total_bonus: number;
  total_redeemed: number;
  net_available: number;
}

export interface RewardPointHistoryItem {
  date: string;
  type: 'earned' | 'deducted' | 'redeemed' | 'bonus';
  points: number;
  description?: string;
  account_id: string;
  account_name: string;
  source_id: string;
  balance: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
  pages: number;
}

export interface TransactionSummary {
  total_income: number;
  total_expense: number;
  net_amount: number;
  transaction_count: number;
}


// PDF LLM Import Types
export interface LLMTransactionData {
  date: string;
  amount: number;
  description: string;
  transaction_type: string;
  payee?: string;
  category?: string;
  confidence: number;
}

export interface PDFLLMSystemStatus {
  pdf_processor: string;
  ollama_service: string;
  available_models: string[];
  recommended_models: string[];
}

export interface PDFLLMPreviewResponse {
  extraction_method: string;
  text_length: number;
  has_financial_data: boolean;
  estimated_processing_time: number;
  preview_text: string;
  error?: string;
}

export interface PDFLLMImportResponse {
  status: string;
  extraction_method: string;
  extracted_text: string;
  transactions: LLMTransactionData[];
  processing_notes: string[];
  transaction_count?: number;
  transactions_created?: number;
  import_errors?: string[];
  message?: string;
  error?: string;
}

// XLS LLM Import Types
export interface XLSLLMSystemStatus {
  xls_processor: string;
  ollama_service: string;
  available_models: string[];
  recommended_models: string[];
  supported_formats: string[];
}

export interface XLSLLMPreviewResponse {
  extraction_method: string;
  text_length: number;
  has_financial_data: boolean;
  estimated_processing_time: number;
  preview_text: string;
  file_info: any;
  sheet_count: number;
  error?: string;
}

export interface XLSLLMImportResponse {
  status: string;
  extraction_method: string;
  extracted_text: string;
  transactions: LLMTransactionData[];
  processing_notes: string[];
  file_info: any;
  transaction_count?: number;
  transactions_created?: number;
  import_errors?: string[];
  ai_predictions_made?: number;
  training_stats?: any;
  message?: string;
  error?: string;
}
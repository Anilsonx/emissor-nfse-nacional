import { hosts, type Environment, type Issuer, type NonSimplesTax } from './dps'
import { notaError, type Config } from './notas'

/** The `vars` of wrangler.jsonc that describe the issuer. */
export type IssuerVars = Pick<
  Env,
  | 'NFSE_ENVIRONMENT'
  | 'ISSUER_CNPJ'
  | 'ISSUER_CITY_CODE'
  | 'ISSUER_MUNICIPAL_SUBSCRIPTION'
  | 'ISSUER_SIMPLES_OPTION'
  | 'ISSUER_SIMPLES_APURATION'
  | 'ISSUER_SIMPLES_TOTAL_TAX_PERCENT'
  | 'ISSUER_ISS_RATE_PERCENT'
  | 'ISSUER_ISS_DECLARE_RATE'
  | 'ISSUER_ISS_RETENTION'
  | 'ISSUER_SPECIAL_REGIME'
  | 'ISSUER_TOTTRIB_FEDERAL_PERCENT'
  | 'ISSUER_TOTTRIB_STATE_PERCENT'
  | 'ISSUER_TOTTRIB_MUNICIPAL_PERCENT'
  | 'ISSUER_IBSCBS_CST'
  | 'ISSUER_IBSCBS_CLASS_TRIB'
  | 'ISSUER_IBSCBS_OPERATION_CODE'
  | 'ISSUER_IBSCBS_RECIPIENT'
  | 'ISSUER_IBSCBS_FINAL_CONSUMER'
  | 'DPS_SERIES'
>

/** pTotTribSN in the layout (TSDec2V2): up to 2 digits and, optionally, 2 decimals. */
const SIMPLES_RATE = /^(0|0\.\d{2}|[1-9]\d?(\.\d{2})?)$/

/** pAliq in the layout (TSDec1V2): 1 digit and, optionally, 2 decimals. */
const ISS_RATE = /^\d(\.\d{2})?$/

/** Each pTotTrib in the layout (TSDec3V2): up to 3 digits and, optionally, 2 decimals. */
const TOTTRIB_RATE = /^(0|0\.\d{2}|[1-9]\d{0,2}(\.\d{2})?)$/

/** What is missing or wrong in the vars, so a new install fails with a clear message instead of a rejected nota. */
export const configProblems = (vars: IssuerVars): string[] => {
  const isMeEpp = vars.ISSUER_SIMPLES_OPTION === '3'
  const isNotOptedIn = vars.ISSUER_SIMPLES_OPTION === '1'
  const checks: Array<[boolean, string]> = [
    [Object.keys(hosts).includes(vars.NFSE_ENVIRONMENT), 'NFSE_ENVIRONMENT: "production" or "restricted"'],
    [/^\d{14}$/.test((vars.ISSUER_CNPJ ?? '').replace(/\D/g, '')), 'ISSUER_CNPJ: the 14 digits of the CNPJ'],
    [/^\d{7}$/.test(vars.ISSUER_CITY_CODE ?? ''), 'ISSUER_CITY_CODE: the 7-digit IBGE code of the city'],
    [['1', '2', '3'].includes(vars.ISSUER_SIMPLES_OPTION), 'ISSUER_SIMPLES_OPTION: 1 (not opted in), 2 (MEI) or 3 (ME/EPP)'],
    [!isMeEpp || ['1', '2', '3'].includes(vars.ISSUER_SIMPLES_APURATION), 'ISSUER_SIMPLES_APURATION: 1, 2 or 3'],
    [!isMeEpp || SIMPLES_RATE.test(vars.ISSUER_SIMPLES_TOTAL_TAX_PERCENT ?? ''), 'ISSUER_SIMPLES_TOTAL_TAX_PERCENT: the approximate Simples rate, e.g. "6.00"'],
    // Not opted in (Lucro Presumido/Real, cooperatives): the fiscal parameters the Simples DPS does not
    // carry. Without them the government rejects the nota (E0713) or leaves it out of conformity (IBSCBS).
    // The ISS rate is only DECLARED (pAliq) when the municipality of incidence is not "ATIVO" in the
    // National System (ISSUER_ISS_DECLARE_RATE = "1"); with an active municipality the government
    // forbids pAliq for a non-opted-in issuer, so the rate is only required in that case.
    [!isNotOptedIn || vars.ISSUER_ISS_DECLARE_RATE !== '1' || ISS_RATE.test(vars.ISSUER_ISS_RATE_PERCENT ?? ''), 'ISSUER_ISS_RATE_PERCENT: the ISS rate of the service, e.g. "5.00" (required when ISSUER_ISS_DECLARE_RATE is "1")'],
    [!isNotOptedIn || !vars.ISSUER_ISS_RETENTION || ['1', '2', '3'].includes(vars.ISSUER_ISS_RETENTION), 'ISSUER_ISS_RETENTION: 1 (not retained), 2 (by the taker) or 3 (by an intermediary)'],
    [
      !isNotOptedIn || !vars.ISSUER_SPECIAL_REGIME || ['0', '1', '2', '3', '4', '5', '6', '9'].includes(vars.ISSUER_SPECIAL_REGIME),
      'ISSUER_SPECIAL_REGIME: a code of the layout, e.g. "0" (none)',
    ],
    [!isNotOptedIn || TOTTRIB_RATE.test(vars.ISSUER_TOTTRIB_FEDERAL_PERCENT ?? ''), 'ISSUER_TOTTRIB_FEDERAL_PERCENT: approximate federal taxes in percent, e.g. "13.45"'],
    [!isNotOptedIn || TOTTRIB_RATE.test(vars.ISSUER_TOTTRIB_STATE_PERCENT ?? ''), 'ISSUER_TOTTRIB_STATE_PERCENT: approximate state taxes in percent, e.g. "0.00"'],
    [!isNotOptedIn || TOTTRIB_RATE.test(vars.ISSUER_TOTTRIB_MUNICIPAL_PERCENT ?? ''), 'ISSUER_TOTTRIB_MUNICIPAL_PERCENT: approximate municipal taxes in percent, e.g. "5.00"'],
    [!isNotOptedIn || /^\d{3}$/.test(vars.ISSUER_IBSCBS_CST ?? ''), 'ISSUER_IBSCBS_CST: the 3-digit IBS/CBS situation code'],
    [!isNotOptedIn || /^\d{6}$/.test(vars.ISSUER_IBSCBS_CLASS_TRIB ?? ''), 'ISSUER_IBSCBS_CLASS_TRIB: the 6-digit IBS/CBS classification code'],
    [!isNotOptedIn || /^\d{6}$/.test(vars.ISSUER_IBSCBS_OPERATION_CODE ?? ''), 'ISSUER_IBSCBS_OPERATION_CODE: the 6-digit operation indicator code'],
    [!isNotOptedIn || !vars.ISSUER_IBSCBS_RECIPIENT || ['0', '1'].includes(vars.ISSUER_IBSCBS_RECIPIENT), 'ISSUER_IBSCBS_RECIPIENT: 0 (the taker) or 1 (a third party)'],
    [!isNotOptedIn || !vars.ISSUER_IBSCBS_FINAL_CONSUMER || ['0', '1'].includes(vars.ISSUER_IBSCBS_FINAL_CONSUMER), 'ISSUER_IBSCBS_FINAL_CONSUMER: 0 or 1'],
    [/^\d{1,5}$/.test(vars.DPS_SERIES ?? ''), 'DPS_SERIES: up to 5 digits'],
  ]
  return checks.filter(([isValid]) => !isValid).map(([, problem]) => problem)
}

export const configFrom = (vars: IssuerVars): Config => {
  const problems = configProblems(vars)
  if (problems.length) throw notaError(500, `fix the vars in wrangler.jsonc: ${problems.join('; ')}`)
  const issuer: Issuer = {
    cnpj: vars.ISSUER_CNPJ,
    cityCode: vars.ISSUER_CITY_CODE,
    municipalSubscription: vars.ISSUER_MUNICIPAL_SUBSCRIPTION || undefined,
    simplesNacionalOption: vars.ISSUER_SIMPLES_OPTION as Issuer['simplesNacionalOption'],
    simplesNacionalApuration: (vars.ISSUER_SIMPLES_APURATION || undefined) as Issuer['simplesNacionalApuration'],
    simplesNacionalTotalTaxPercent: vars.ISSUER_SIMPLES_TOTAL_TAX_PERCENT || undefined,
    ...(vars.ISSUER_SIMPLES_OPTION === '1'
      ? {
          nonSimplesTax: {
            issRatePercent: vars.ISSUER_ISS_RATE_PERCENT,
            declareIssRate: vars.ISSUER_ISS_DECLARE_RATE === '1',
            issRetention: (vars.ISSUER_ISS_RETENTION || undefined) as NonSimplesTax['issRetention'],
            specialRegime: vars.ISSUER_SPECIAL_REGIME || undefined,
            totalTaxPercents: {
              federal: vars.ISSUER_TOTTRIB_FEDERAL_PERCENT,
              state: vars.ISSUER_TOTTRIB_STATE_PERCENT,
              municipal: vars.ISSUER_TOTTRIB_MUNICIPAL_PERCENT,
            },
            ibsCbs: {
              cst: vars.ISSUER_IBSCBS_CST,
              classTrib: vars.ISSUER_IBSCBS_CLASS_TRIB,
              operationCode: vars.ISSUER_IBSCBS_OPERATION_CODE,
              recipient: (vars.ISSUER_IBSCBS_RECIPIENT || undefined) as NonSimplesTax['ibsCbs']['recipient'],
              finalConsumer: (vars.ISSUER_IBSCBS_FINAL_CONSUMER || undefined) as NonSimplesTax['ibsCbs']['finalConsumer'],
            },
          },
        }
      : {}),
  }
  return { environment: vars.NFSE_ENVIRONMENT as Environment, issuer, series: vars.DPS_SERIES }
}

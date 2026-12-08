import { describe, expect, it } from 'vitest'
import { configFrom, configProblems, type IssuerVars } from './config'

const vars = (overrides: Partial<IssuerVars> = {}): IssuerVars => ({
  NFSE_ENVIRONMENT: 'restricted',
  ISSUER_CNPJ: '11.222.333/0001-81',
  ISSUER_CITY_CODE: '3550308',
  ISSUER_MUNICIPAL_SUBSCRIPTION: '',
  ISSUER_SIMPLES_OPTION: '3',
  ISSUER_SIMPLES_APURATION: '1',
  ISSUER_SIMPLES_TOTAL_TAX_PERCENT: '6.00',
  ISSUER_ISS_RATE_PERCENT: '',
  ISSUER_ISS_DECLARE_RATE: '',
  ISSUER_ISS_RETENTION: '',
  ISSUER_SPECIAL_REGIME: '',
  ISSUER_TOTTRIB_FEDERAL_PERCENT: '',
  ISSUER_TOTTRIB_STATE_PERCENT: '',
  ISSUER_TOTTRIB_MUNICIPAL_PERCENT: '',
  ISSUER_IBSCBS_CST: '',
  ISSUER_IBSCBS_CLASS_TRIB: '',
  ISSUER_IBSCBS_OPERATION_CODE: '',
  ISSUER_IBSCBS_RECIPIENT: '',
  ISSUER_IBSCBS_FINAL_CONSUMER: '',
  DPS_SERIES: '1',
  ...overrides,
})

/** A complete configuration of an issuer outside the Simples (Lucro Presumido), as its accountant sets it. */
const presumedVars = (overrides: Partial<IssuerVars> = {}): IssuerVars =>
  vars({
    ISSUER_SIMPLES_OPTION: '1',
    ISSUER_SIMPLES_APURATION: '',
    ISSUER_SIMPLES_TOTAL_TAX_PERCENT: '',
    ISSUER_ISS_RATE_PERCENT: '5.00',
    ISSUER_ISS_RETENTION: '1',
    ISSUER_SPECIAL_REGIME: '0',
    ISSUER_TOTTRIB_FEDERAL_PERCENT: '13.45',
    ISSUER_TOTTRIB_STATE_PERCENT: '0.00',
    ISSUER_TOTTRIB_MUNICIPAL_PERCENT: '5.00',
    ISSUER_IBSCBS_CST: '000',
    ISSUER_IBSCBS_CLASS_TRIB: '000001',
    ISSUER_IBSCBS_OPERATION_CODE: '100001',
    ISSUER_IBSCBS_RECIPIENT: '0',
    ISSUER_IBSCBS_FINAL_CONSUMER: '0',
    ...overrides,
  })

const names = (problems: string[]): string[] => problems.map((problem) => problem.split(':')[0] ?? '')

describe('configProblems', () => {
  it('accepts a complete ME/EPP configuration', () => {
    expect(configProblems(vars())).toEqual([])
  })

  it('lists what a fresh install still has to fill in', () => {
    const fresh = vars({ ISSUER_CNPJ: '', ISSUER_CITY_CODE: '', ISSUER_SIMPLES_OPTION: '', ISSUER_SIMPLES_TOTAL_TAX_PERCENT: '' })
    expect(names(configProblems(fresh))).toEqual(['ISSUER_CNPJ', 'ISSUER_CITY_CODE', 'ISSUER_SIMPLES_OPTION'])
  })

  it('asks ME/EPP for the Simples rate in the layout format', () => {
    expect(names(configProblems(vars({ ISSUER_SIMPLES_TOTAL_TAX_PERCENT: '15,50' })))).toEqual(['ISSUER_SIMPLES_TOTAL_TAX_PERCENT'])
    expect(names(configProblems(vars({ ISSUER_SIMPLES_TOTAL_TAX_PERCENT: '' })))).toEqual(['ISSUER_SIMPLES_TOTAL_TAX_PERCENT'])
    expect(configProblems(vars({ ISSUER_SIMPLES_TOTAL_TAX_PERCENT: '15.50' }))).toEqual([])
  })

  it('does not ask MEI for the Simples fields', () => {
    expect(configProblems(vars({ ISSUER_SIMPLES_OPTION: '2', ISSUER_SIMPLES_APURATION: '', ISSUER_SIMPLES_TOTAL_TAX_PERCENT: '' }))).toEqual([])
  })

  it('accepts a complete configuration of an issuer outside the Simples', () => {
    expect(configProblems(presumedVars())).toEqual([])
  })

  it('asks a non-opted-in issuer for the fiscal parameters its DPS carries', () => {
    const missing = vars({ ISSUER_SIMPLES_OPTION: '1', ISSUER_SIMPLES_APURATION: '', ISSUER_SIMPLES_TOTAL_TAX_PERCENT: '' })
    expect(names(configProblems(missing))).toEqual([
      'ISSUER_TOTTRIB_FEDERAL_PERCENT',
      'ISSUER_TOTTRIB_STATE_PERCENT',
      'ISSUER_TOTTRIB_MUNICIPAL_PERCENT',
      'ISSUER_IBSCBS_CST',
      'ISSUER_IBSCBS_CLASS_TRIB',
      'ISSUER_IBSCBS_OPERATION_CODE',
    ])
    // The ISS rate is only asked of who declares it (municipality outside the National System).
    expect(names(configProblems(presumedVars({ ISSUER_ISS_DECLARE_RATE: '1', ISSUER_ISS_RATE_PERCENT: '' })))).toEqual(['ISSUER_ISS_RATE_PERCENT'])
  })

  it('checks the formats of the non-Simples parameters', () => {
    expect(names(configProblems(presumedVars({ ISSUER_ISS_DECLARE_RATE: '1', ISSUER_ISS_RATE_PERCENT: '5,00' })))).toEqual(['ISSUER_ISS_RATE_PERCENT'])
    expect(names(configProblems(presumedVars({ ISSUER_ISS_DECLARE_RATE: '1', ISSUER_ISS_RATE_PERCENT: '15.00' })))).toEqual(['ISSUER_ISS_RATE_PERCENT'])
    expect(names(configProblems(presumedVars({ ISSUER_TOTTRIB_FEDERAL_PERCENT: '1345' })))).toEqual(['ISSUER_TOTTRIB_FEDERAL_PERCENT'])
    expect(names(configProblems(presumedVars({ ISSUER_IBSCBS_CST: '00' })))).toEqual(['ISSUER_IBSCBS_CST'])
    expect(names(configProblems(presumedVars({ ISSUER_IBSCBS_CLASS_TRIB: '12345' })))).toEqual(['ISSUER_IBSCBS_CLASS_TRIB'])
    expect(names(configProblems(presumedVars({ ISSUER_ISS_RETENTION: '4' })))).toEqual(['ISSUER_ISS_RETENTION'])
    expect(names(configProblems(presumedVars({ ISSUER_SPECIAL_REGIME: '7' })))).toEqual(['ISSUER_SPECIAL_REGIME'])
  })

  it('accepts only the two government environments', () => {
    expect(names(configProblems(vars({ NFSE_ENVIRONMENT: 'homologacao' })))).toEqual(['NFSE_ENVIRONMENT'])
    expect(names(configProblems(vars({ NFSE_ENVIRONMENT: 'toString' })))).toEqual(['NFSE_ENVIRONMENT'])
  })

  it('checks the city code and the series', () => {
    expect(names(configProblems(vars({ ISSUER_CITY_CODE: '355030', DPS_SERIES: '123456' })))).toEqual(['ISSUER_CITY_CODE', 'DPS_SERIES'])
  })
})

describe('configFrom', () => {
  it('builds the issuer and leaves empty optional fields out', () => {
    expect(configFrom(vars())).toEqual({
      environment: 'restricted',
      series: '1',
      issuer: {
        cnpj: '11.222.333/0001-81',
        cityCode: '3550308',
        municipalSubscription: undefined,
        simplesNacionalOption: '3',
        simplesNacionalApuration: '1',
        simplesNacionalTotalTaxPercent: '6.00',
      },
    })
  })

  it('builds the fiscal parameters of an issuer outside the Simples', () => {
    expect(configFrom(presumedVars()).issuer.nonSimplesTax).toEqual({
      issRatePercent: '5.00',
      declareIssRate: false,
      issRetention: '1',
      specialRegime: '0',
      totalTaxPercents: { federal: '13.45', state: '0.00', municipal: '5.00' },
      ibsCbs: { cst: '000', classTrib: '000001', operationCode: '100001', recipient: '0', finalConsumer: '0' },
    })
  })

  it('refuses a non-opted-in issuer without the fiscal parameters', () => {
    expect(() => configFrom(vars({ ISSUER_SIMPLES_OPTION: '1' }))).toThrow(expect.objectContaining({ status: 500, message: expect.stringMatching(/ISSUER_TOTTRIB_FEDERAL_PERCENT/) }))
    expect(() => configFrom(presumedVars({ ISSUER_ISS_DECLARE_RATE: '1', ISSUER_ISS_RATE_PERCENT: '' }))).toThrow(expect.objectContaining({ status: 500, message: expect.stringMatching(/ISSUER_ISS_RATE_PERCENT/) }))
  })

  it('refuses incomplete vars with a 500 that names them', () => {
    expect(() => configFrom(vars({ ISSUER_CNPJ: '' }))).toThrow(expect.objectContaining({ status: 500, message: expect.stringMatching(/ISSUER_CNPJ/) }))
  })
})

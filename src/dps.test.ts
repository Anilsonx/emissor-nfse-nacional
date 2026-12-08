import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { brasiliaDateTime, buildCancellation, buildDps, dpsId, type DpsInput, type Environment, type Issuer, type NonSimplesTax, type Taker } from './dps'

const issuer: Issuer = {
  cnpj: '11.222.333/0001-81',
  cityCode: '3550308',
  municipalSubscription: '12345',
  simplesNacionalOption: '3',
  simplesNacionalApuration: '1',
  simplesNacionalTotalTaxPercent: '6.00',
}

const input = (overrides: Partial<DpsInput> = {}): DpsInput => ({
  environment: 'production',
  issuer,
  series: '1',
  number: 42,
  issuedAt: new Date('2026-11-12T15:00:00Z'),
  competence: '2026-11-10',
  taker: { taxId: '123.456.789-09', name: 'Maria & João <Silva>', email: 'maria@example.com' },
  serviceCode: '080201',
  nbsCode: '122051900',
  description: 'Curso online “Fotografia & Luz”',
  valueCents: 9700,
  ...overrides,
})

const dir = mkdtempSync(join(tmpdir(), 'nfse-xsd-'))

/** Validates `xml` against the official schema of the environment; returns xmllint's complaint, if any. */
const schemaErrors = (xml: string, environment: Environment, schema: string): string => {
  const file = join(dir, `${Math.random()}.xml`)
  writeFileSync(file, xml)
  try {
    execFileSync('xmllint', ['--noout', '--schema', join(import.meta.dirname, '..', 'schemas', environment, schema), file], { stdio: 'pipe' })
    return ''
  } catch (error) {
    return String((error as { stderr?: Buffer }).stderr)
  }
}

describe('buildDps', () => {
  it.each<Environment>(['production', 'restricted'])('passes the official %s schema', (environment) => {
    expect(schemaErrors(buildDps(input({ environment })).xml, environment, 'DPS_v1.01.xsd')).toBe('')
  })

  // SEFIN moved produção restrita to the NT 009 v1.02 layout: it rejects versao="1.01" with
  // E1235 (TVerNFSe pattern). Production still validates 1.01.
  it('stamps the layout version each environment expects', () => {
    expect(buildDps(input({ environment: 'production' })).xml).toContain('<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01">')
    expect(buildDps(input({ environment: 'restricted' })).xml).toContain('<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02">')
    const cancel = (environment: Environment) =>
      buildCancellation({ environment, issuer, accessKey: '15055362213374609000172000000000000126120998265584', at: new Date(), reasonCode: '2', reason: 'Serviço não prestado' })
    expect(cancel('production')).toContain('versao="1.01"')
    expect(cancel('restricted')).toContain('versao="1.02"')
  })

  it('places the NBS code where each environment expects it', () => {
    expect(buildDps(input()).xml).toMatch(/<cServ><cTribNac>080201<\/cTribNac><xDescServ>[^<]*<\/xDescServ><cNBS>122051900<\/cNBS><\/cServ>/)
    expect(buildDps(input({ environment: 'restricted' })).xml).toContain('<cServ><cTribNac>080201</cTribNac><cNBS>122051900</cNBS><xDescServ>')
    expect(buildDps(input({ nbsCode: undefined })).xml).toMatch(/<cServ><cTribNac>080201<\/cTribNac><xDescServ>[^<]*<\/xDescServ><\/cServ>/)
  })

  it('passes without a taker', () => {
    expect(schemaErrors(buildDps(input({ taker: undefined })).xml, 'production', 'DPS_v1.01.xsd')).toBe('')
  })

  it('uses the CNPJ element for a company taker', () => {
    const { xml } = buildDps(input({ taker: { taxId: '11.444.777/0001-61', name: 'Empresa' } }))
    expect(xml).toContain('<toma><CNPJ>11444777000161</CNPJ><xNome>Empresa</xNome></toma>')
    expect(schemaErrors(xml, 'production', 'DPS_v1.01.xsd')).toBe('')
  })

  it('writes canonical XML: escaped text, no whitespace between tags, no self-closing tags', () => {
    const { xml } = buildDps(input())
    expect(xml).toContain('<xNome>Maria &amp; João &lt;Silva&gt;</xNome>')
    expect(xml).not.toMatch(/>\s+</)
    expect(xml).not.toMatch(/\/>/)
  })

  it('identifies the DPS by city, CNPJ, series and number', () => {
    expect(dpsId(issuer, '1', 42)).toBe('DPS3550308211222333000181' + '00001' + '000000000000042')
    expect(buildDps(input()).id).toHaveLength(45)
  })

  it('states the Simples rate for ME/EPP and the plain indicator otherwise', () => {
    expect(buildDps(input()).xml).toContain('<totTrib><pTotTribSN>6.00</pTotTribSN></totTrib>')
    const notOptedIn = buildDps(input({ issuer: { ...issuer, simplesNacionalOption: '1' } })).xml
    expect(notOptedIn).toContain('<totTrib><indTotTrib>0</indTotTrib></totTrib>')
    expect(notOptedIn).not.toContain('regApTribSN')
  })

  // Rules E0162, E0174, E0583, E0600 and E0710: a MEI states no Simples apuration, special regime, retention, rate or Simples rate.
  it.each<Environment>(['production', 'restricted'])('builds what the rules ask of a MEI in the %s schema', (environment) => {
    const mei: Issuer = { cnpj: issuer.cnpj, cityCode: issuer.cityCode, simplesNacionalOption: '2' }
    const { xml } = buildDps(input({ environment, issuer: mei }))
    expect(schemaErrors(xml, environment, 'DPS_v1.01.xsd')).toBe('')
    expect(xml).toContain('<regTrib><opSimpNac>2</opSimpNac><regEspTrib>0</regEspTrib></regTrib>')
    expect(xml).toContain('<tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun><totTrib><indTotTrib>0</indTotTrib></totTrib>')
  })

  describe('export of services', () => {
    const address = { country: 'us', postalCode: '94105', city: 'San Francisco', region: 'CA', street: 'Market St', number: '1' }
    const abroad: Taker = {
      name: 'Acme Inc.',
      email: 'billing@acme.example',
      abroad: {
        nif: '12-3456789',
        address,
      },
    }
    const exported = (overrides: Partial<DpsInput> = {}) =>
      input({ taker: abroad, serviceCode: '010101', nbsCode: '115022000', export: { resultCountry: 'us', currency: '220', foreignValueCents: 1800 }, ...overrides })

    it.each<Environment>(['production', 'restricted'])('passes the official %s schema', (environment) => {
      expect(schemaErrors(buildDps(exported({ environment })).xml, environment, 'DPS_v1.01.xsd')).toBe('')
    })

    it.each<Environment>(['production', 'restricted'])('passes the %s schema for a MEI and a taker without NIF', (environment) => {
      const mei: Issuer = { cnpj: issuer.cnpj, cityCode: issuer.cityCode, simplesNacionalOption: '2' }
      const taker: Taker = { name: 'Acme', abroad: { noNifReason: '1', address: { ...address, complement: 'Suite 5', district: 'SoMa' } } }
      const { xml } = buildDps(exported({ environment, issuer: mei, taker }))
      expect(schemaErrors(xml, environment, 'DPS_v1.01.xsd')).toBe('')
      expect(xml).toContain('<toma><cNaoNIF>1</cNaoNIF><xNome>Acme</xNome><end><endExt><cPais>US</cPais>')
      expect(xml).toContain('<xCpl>Suite 5</xCpl><xBairro>SoMa</xBairro></end>')
    })

    // Rules E0242, E0233: a NIF needs the name and the address abroad; the neighbourhood falls back to the city.
    it('identifies the taker abroad by NIF and foreign address', () => {
      expect(buildDps(exported()).xml).toContain(
        '<toma><NIF>12-3456789</NIF><xNome>Acme Inc.</xNome><end><endExt><cPais>US</cPais><cEndPost>94105</cEndPost><xCidade>San Francisco</xCidade><xEstProvReg>CA</xEstProvReg></endExt><xLgr>Market St</xLgr><nro>1</nro><xBairro>San Francisco</xBairro></end><email>billing@acme.example</email></toma>',
      )
    })

    // Rules E0330, E0333, E0341, E0343, E0345, E0354: comExt with no "unknown" values and no DI/RE.
    it('adds the foreign trade group after the service code', () => {
      expect(buildDps(exported()).xml).toContain(
        '</cServ><comExt><mdPrestacao>1</mdPrestacao><vincPrest>0</vincPrest><tpMoeda>220</tpMoeda><vServMoeda>18.00</vServMoeda><mecAFComexP>01</mecAFComexP><mecAFComexT>01</mecAFComexT><movTempBens>1</movTempBens><mdic>0</mdic></comExt></serv>',
      )
      const custom = buildDps(exported({ export: { resultCountry: 'DE', currency: '978', foreignValueCents: 5, mode: '2', relationship: '1', issuerSupport: '02', takerSupport: '24', shareWithMdic: true } })).xml
      expect(custom).toContain('<comExt><mdPrestacao>2</mdPrestacao><vincPrest>1</vincPrest><tpMoeda>978</tpMoeda><vServMoeda>0.05</vServMoeda><mecAFComexP>02</mecAFComexP><mecAFComexT>24</mecAFComexT><movTempBens>1</movTempBens><mdic>1</mdic></comExt>')
    })

    // Rules E0580, E0590, E0602: export of services, the result country, no retention and no rate.
    it('states the export with the result country', () => {
      expect(buildDps(exported()).xml).toContain('<tribMun><tribISSQN>3</tribISSQN><cPaisResult>US</cPaisResult><tpRetISSQN>1</tpRetISSQN></tribMun><totTrib><pTotTribSN>6.00</pTotTribSN></totTrib>')
    })

    it.each<Environment>(['production', 'restricted'])('passes the %s schema for a taker abroad with no NIF nor address', (environment) => {
      const { xml } = buildDps(exported({ environment, taker: { name: 'Bucksense', phone: '(63) 98418-5192', email: 'a@b.example', abroad: { noNifReason: '2' } } }))
      expect(schemaErrors(xml, environment, 'DPS_v1.01.xsd')).toBe('')
      expect(xml).toContain('<toma><cNaoNIF>2</cNaoNIF><xNome>Bucksense</xNome><fone>63984185192</fone><email>a@b.example</email></toma>')
    })

    it('keeps the service in the issuer city', () => {
      expect(buildDps(exported()).xml).toContain('<locPrest><cLocPrestacao>3550308</cLocPrestacao></locPrest>')
    })
  })

  it.each<Environment>(['production', 'restricted'])('passes the %s schema when replacing a nota', (environment) => {
    const replaces = { accessKey: '35503082211222333000181000000000000126111234567890', reasonCode: '99' as const, reason: 'Moeda errada' }
    const { xml } = buildDps(input({ environment, replaces }))
    expect(schemaErrors(xml, environment, 'DPS_v1.01.xsd')).toBe('')
    expect(xml).toContain(`<cLocEmi>3550308</cLocEmi><subst><chSubstda>${replaces.accessKey}</chSubstda><cMotivo>99</cMotivo><xMotivo>Moeda errada...</xMotivo></subst><prest>`)
  })

  describe('issuer outside the Simples Nacional (Lucro Presumido)', () => {
    const nonSimplesTax: NonSimplesTax = {
      issRatePercent: '5.00',
      issRetention: '1',
      specialRegime: '0',
      totalTaxPercents: { federal: '13.45', state: '0.00', municipal: '5.00' },
      ibsCbs: { cst: '000', classTrib: '000001', operationCode: '100001', recipient: '0', finalConsumer: '0' },
    }
    const presumed: Issuer = { cnpj: '13.374.609/0001-72', cityCode: '1505536', simplesNacionalOption: '1', nonSimplesTax }
    const presumedInput = (overrides: Partial<DpsInput> = {}): DpsInput =>
      input({ issuer: presumed, taker: { taxId: '11.444.777/0001-61', name: 'Empresa Cliente' }, serviceCode: '170801', nbsCode: undefined, ...overrides })

    it.each<Environment>(['production', 'restricted'])('passes the official %s schema', (environment) => {
      expect(schemaErrors(buildDps(presumedInput({ environment })).xml, environment, 'DPS_v1.01.xsd')).toBe('')
    })

    it('states no Simples apuration and the configured special regime', () => {
      const { xml } = buildDps(presumedInput())
      expect(xml).toContain('<regTrib><opSimpNac>1</opSimpNac><regEspTrib>0</regEspTrib></regTrib>')
      expect(xml).not.toContain('regApTribSN')
    })

    // E0713 stands (indTotTrib is forbidden), but pAliq is NOT declared by default: with the
    // municipality "ATIVO" in the National System, the government forbids the rate for
    // opSimpNac = 1 and applies the municipal table itself (rejection of 8 Dec 2026).
    it('states the approximate taxes in percents and no ISS rate', () => {
      const { xml } = buildDps(presumedInput())
      expect(xml).toContain('<tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun>')
      expect(xml).not.toContain('pAliq')
      expect(xml).toContain(
        '<totTrib><pTotTrib><pTotTribFed>13.45</pTotTribFed><pTotTribEst>0.00</pTotTribEst><pTotTribMun>5.00</pTotTribMun></pTotTrib></totTrib>',
      )
      expect(xml).not.toContain('indTotTrib')
    })

    it('declares the ISS rate only when the municipality is outside the National System', () => {
      const { xml } = buildDps(presumedInput({ issuer: { ...presumed, nonSimplesTax: { ...nonSimplesTax, declareIssRate: true } } }))
      expect(xml).toContain('<tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN><pAliq>5.00</pAliq></tribMun>')
    })

    it('carries the retention the accountant configured', () => {
      const { xml } = buildDps(presumedInput({ issuer: { ...presumed, nonSimplesTax: { ...nonSimplesTax, issRetention: '2' } } }))
      expect(xml).toContain('<tpRetISSQN>2</tpRetISSQN>')
    })

    it('highlights IBS/CBS after the values, in the shape of each layout', () => {
      // Layout 1.01 (production): finNFSe inside the group, classification inside gIBSCBS.
      const production = buildDps(presumedInput()).xml
      expect(production).toContain(
        '</valores><IBSCBS><finNFSe>0</finNFSe><indFinal>0</indFinal><cIndOp>100001</cIndOp><indDest>0</indDest>' +
          '<valores><trib><gIBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib></gIBSCBS></trib></valores></IBSCBS></infDPS>',
      )
      // NT 009 v1.02 (restricted): finNFSe and indDest at the infDPS root (indDest right after
      // the taker), classification directly under trib, nothing of them inside the group.
      const restricted = buildDps(presumedInput({ environment: 'restricted' })).xml
      expect(restricted).toContain(
        '</valores><IBSCBS><indFinal>0</indFinal><cIndOp>100001</cIndOp>' +
          '<valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib></valores></IBSCBS></infDPS>',
      )
      expect(restricted).toContain('</toma><indDest>0</indDest><serv>')
      expect(production).not.toContain('</toma><indDest>')
      expect(restricted.match(/<finNFSe>/g)).toHaveLength(1)
      expect(restricted.match(/<indDest>/g)).toHaveLength(1)
    })

    it('keeps the legacy shape when the fiscal parameters were not given', () => {
      const bare: Issuer = { cnpj: presumed.cnpj, cityCode: presumed.cityCode, simplesNacionalOption: '1' }
      const { xml } = buildDps(presumedInput({ issuer: bare }))
      expect(xml).toContain('<totTrib><indTotTrib>0</indTotTrib></totTrib>')
      expect(xml).not.toContain('IBSCBS')
      expect(xml).not.toContain('pAliq')
    })
  })

  it('formats money and Brasília time', () => {
    expect(buildDps(input({ valueCents: 1990 })).xml).toContain('<vServ>19.90</vServ>')
    expect(brasiliaDateTime(new Date('2026-11-12T02:30:00Z'))).toBe('2026-11-11T23:30:00-03:00')
  })
})

describe('buildCancellation', () => {
  const accessKey = '35503082211222333000181000000000000126111234567890'

  it.each<Environment>(['production', 'restricted'])('passes the official %s schema', (environment) => {
    const xml = buildCancellation({ environment, issuer, accessKey, at: new Date(), reasonCode: '2', reason: 'Venda reembolsada' })
    expect(schemaErrors(xml, environment, 'pedRegEvento_v1.01.xsd')).toBe('')
  })

  it('pads a short reason to the 15-character minimum', () => {
    const xml = buildCancellation({ environment: 'production', issuer, accessKey, at: new Date(), reasonCode: '9', reason: 'Reembolso' })
    expect(xml).toContain('<xMotivo>Reembolso......</xMotivo>')
  })
})

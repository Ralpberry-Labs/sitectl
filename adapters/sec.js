// SEC EDGAR filings (no key). The SEC requires a descriptive User-Agent with a contact address;
// override it with SITECTL_SEC_UA="Your Name you@example.com".

const UA = process.env.SITECTL_SEC_UA || 'Sitectl admin@sitectl.example';
const headers = { 'user-agent': UA };

const lookup = [
  { fetch: { url: 'https://www.sec.gov/files/company_tickers.json', headers, cache: 86400, timeout: 60 } },
  { value: '{{ values(data) }}' },
  { filter: 'upper(item.ticker) == upper(args.company) || str(item.cik_str) == str(int(args.company)) || contains(item.title, args.company)' },
  { assert: { expr: 'data.length > 0', message: 'No SEC registrant matches "{{ args.company }}"' } },
  { set: { cik: '{{ str(data.find(c => upper(c.ticker) == upper(args.company)) ? data.find(c => upper(c.ticker) == upper(args.company)).cik_str : data[0].cik_str) }}' } },
  { fetch: { url: 'https://data.sec.gov/submissions/CIK{{ "0000000000".slice(len(vars.cik)) + vars.cik }}.json', headers, cache: 3600, timeout: 60 } },
];

export default {
  site: 'sec',
  title: 'SEC EDGAR',
  domain: 'sec.gov',
  description: 'US company filings (10-K, 10-Q, 8-K, insider trades) and registrant lookup from SEC EDGAR',
  commands: {
    filings: {
      description: 'Latest filings for a company (by ticker, CIK or name)',
      args: [
        { name: 'company', positional: true, required: true, help: 'Ticker (AAPL), CIK (320193) or company name' },
        { name: 'form', type: 'string', help: 'Only this form type, e.g. 10-K, 10-Q, 8-K, 4' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 1000, help: 'Number of filings' },
      ],
      columns: ['date', 'form', 'description', 'report_date', 'url'],
      examples: ['AAPL --limit 5', 'TSLA --form 10-K --limit 3', 'Microsoft --form 8-K'],
      pipeline: [
        ...lookup,
        { set: { r: '{{ data.filings.recent }}', company: '{{ data.name }}', cikn: '{{ int(data.cik) }}' } },
        { value: '{{ range(len(data.filings.recent.form)) }}' },
        {
          map: {
            date: '{{ vars.r.filingDate[item] }}',
            form: '{{ vars.r.form[item] }}',
            description: '{{ vars.r.primaryDocDescription[item] || vars.r.form[item] }}',
            report_date: '{{ vars.r.reportDate[item] }}',
            company: '{{ vars.company }}',
            accession: '{{ vars.r.accessionNumber[item] }}',
            url: '{{ "https://www.sec.gov/Archives/edgar/data/" + vars.cikn + "/" + replace(vars.r.accessionNumber[item], "-", "") + "/" + vars.r.primaryDocument[item] }}',
          },
        },
        { filter: '!args.form || upper(item.form) == upper(args.form)' },
        { limit: '{{ args.limit }}' },
      ],
    },
    company: {
      description: 'Registrant profile: CIK, industry, state, fiscal year, tickers',
      args: [{ name: 'company', positional: true, required: true, help: 'Ticker, CIK or company name' }],
      columns: ['name', 'cik', 'tickers', 'exchanges', 'industry', 'category', 'state', 'fiscal_year_end', 'phone'],
      examples: ['AAPL', 'NVDA'],
      pipeline: [
        ...lookup,
        {
          value: {
            name: '{{ data.name }}',
            cik: '{{ data.cik }}',
            tickers: '{{ join(data.tickers) }}',
            exchanges: '{{ join(data.exchanges) }}',
            industry: '{{ data.sicDescription }}',
            category: '{{ data.category }}',
            state: '{{ data.stateOfIncorporation }}',
            fiscal_year_end: '{{ data.fiscalYearEnd ? slice(data.fiscalYearEnd, 0, 2) + "-" + slice(data.fiscalYearEnd, 2) : "" }}',
            phone: '{{ data.phone }}',
            address: '{{ join(compact([data.addresses.business.street1, data.addresses.business.city, data.addresses.business.stateOrCountry, data.addresses.business.zipCode])) }}',
            filings: '{{ len(data.filings.recent.form) }}',
            url: '{{ "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=" + data.cik }}',
          },
        },
      ],
    },
  },
};

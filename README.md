# bc-support-copilot

Work in progress. A demo support agent for Microsoft Dynamics 365 Business Central tickets:
hybrid search over the public documentation, read-only checks on a synthetic database via MCP,
and an eval suite against a no-tools baseline.

All data in this repository is synthetic. No real tickets, customer data or company documents are used.

## Internal knowledge base (synthetic)

`kb/` simulates what a company's support team writes over the years: 25 articles (2019-2025, English and Italian)
and 20 closed helpdesk notes, for the fictional company CRONUS. Like a real one, it contains company-specific
setup, duplicates, drafts and entries that went out of date without anyone marking them.
All of it was invented for this demo: no real company's knowledge base was used.

## Documentation source and license

The documentation is taken from [MicrosoftDocs/dynamics365smb-docs](https://github.com/MicrosoftDocs/dynamics365smb-docs),
© Microsoft, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The texts are split into chunks and indexed; they are not redistributed in this repository.
To fetch them locally, see `scripts/fetch-docs.sh`.

The code is licensed under MIT (see `LICENSE`).

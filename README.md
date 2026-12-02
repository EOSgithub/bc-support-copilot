# bc-support-copilot

Work in progress. A demo support agent for Microsoft Dynamics 365 Business Central tickets:
hybrid search over the public documentation, read-only checks on a synthetic database via MCP,
and an eval suite against a no-tools baseline.

All data in this repository is synthetic. No real tickets, customer data or company documents are used.

## Documentation source and license

The documentation is taken from [MicrosoftDocs/dynamics365smb-docs](https://github.com/MicrosoftDocs/dynamics365smb-docs),
© Microsoft, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The texts are split into chunks and indexed; they are not redistributed in this repository.
To fetch them locally, see `scripts/fetch-docs.sh`.

The code is licensed under MIT (see `LICENSE`).

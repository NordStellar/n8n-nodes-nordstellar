import {
	Icon,
	IAuthenticate,
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IHttpRequestOptions,
	INodeProperties,
} from 'n8n-workflow';

const ALLOWED_DOMAIN = 'nordstellar.com';

const US_BASE_URL = 'https://platform-integration-api.nordstellar.com';

const EU_BASE_URL = 'https://platform-integration-api-eu.nordstellar.com';

// Resolves the API base URL from the selected region. EU always wins. Otherwise
// a Base URL stored by a credential saved before the region field existed is
// kept (it may point at the EU host or another nordstellar.com host), and new
// credentials, which have no Base URL, use the US host. Keep in sync with
// requestDefaults in NordStellar.node.ts.
const BASE_URL_EXPRESSION = `$credentials.region === "eu" ? "${EU_BASE_URL}" : $credentials.baseUrl || "${US_BASE_URL}"`;

const ALLOWED_DOMAINS = `${ALLOWED_DOMAIN}, *.${ALLOWED_DOMAIN}`;

function assertUrlIsAllowed(requestOptions: IHttpRequestOptions): void {
	let targetUrl: URL;
	try {
		targetUrl = new URL(requestOptions.url ?? '', requestOptions.baseURL);
	} catch {
		throw new Error(
			`Invalid request URL "${requestOptions.baseURL ?? ''}${requestOptions.url ?? ''}".`,
		);
	}

	if (targetUrl.protocol !== 'https:') {
		throw new Error(
			`Domain not allowed: the NordStellar credential can only be used over HTTPS, got "${targetUrl.protocol}//".`,
		);
	}

	const hostname = targetUrl.hostname.toLowerCase();
	const isAllowed = hostname === ALLOWED_DOMAIN || hostname.endsWith(`.${ALLOWED_DOMAIN}`);
	if (!isAllowed) {
		throw new Error(
			`Domain not allowed: the NordStellar credential can only be used with ${ALLOWED_DOMAIN} domains, got "${hostname}".`,
		);
	}
}

export class NordStellarIntegrationApi implements ICredentialType {
	name = 'nordStellarIntegrationApi';

	displayName = 'NordStellar Integration API';

	documentationUrl = 'https://docs.nordstellar.com';

	icon: Icon = 'file:nordStellar.svg';

	properties: INodeProperties[] = [
		{
			displayName: 'Region',
			name: 'region',
			type: 'options',
			options: [
				{
					name: 'US (Default)',
					value: 'us',
					description: `You log in at platform.nordstellar.com. Uses ${US_BASE_URL}.`,
				},
				{
					name: 'EU',
					value: 'eu',
					description: `You log in at platform-eu.nordstellar.com. Uses ${EU_BASE_URL}.`,
				},
			],
			default: 'us',
			description:
				'The NordStellar region your organization is on. Pick the one whose platform address you use to log in.',
		},
		// Legacy: before the region field existed the Base URL was a free-text field.
		// Kept as a hidden field (not removed, and without displayOptions) so n8n
		// still passes a stored value through at runtime instead of dropping it.
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'hidden',
			default: '',
		},
		{
			displayName: 'Access Token',
			name: 'accessToken',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'Access token generated in the NordStellar platform. Sent as a Bearer token in the Authorization header.',
		},
		// Declared explicitly (instead of letting n8n auto-inject them with an "All"
		// default) so the credential is locked to nordstellar.com even when used in a
		// generic HTTP Request node, not just this node.
		{
			displayName: 'Allowed HTTP Request Domains',
			name: 'allowedHttpRequestDomains',
			type: 'options',
			options: [
				{
					name: 'All',
					value: 'all',
					description: 'Allow all requests when used in the HTTP Request node',
				},
				{
					name: 'Specific Domains',
					value: 'domains',
					description: 'Restrict requests to specific domains',
				},
				{
					name: 'None',
					value: 'none',
					description: 'Block all requests when used in the HTTP Request node',
				},
			],
			default: 'domains',
			description: 'Control which domains this credential can be used with in HTTP Request nodes',
		},
		{
			displayName: 'Allowed Domains',
			name: 'allowedDomains',
			type: 'string',
			default: ALLOWED_DOMAINS,
			placeholder: 'example.com, *.subdomain.com',
			description: 'Comma-separated list of allowed domains (supports wildcards with *)',
			displayOptions: {
				show: {
					allowedHttpRequestDomains: ['domains'],
				},
			},
		},
	];

	// Function form instead of the declarative IAuthenticateGeneric block: the target
	// URL is validated against the nordstellar.com domain whitelist BEFORE the Bearer
	// token is attached, so a manipulated base URL (SSRF) can never leak the token.
	// Runs for every request that uses this credential, including the credential test
	// and pagination follow-up requests.
	authenticate: IAuthenticate = async (
		credentials: ICredentialDataDecryptedObject,
		requestOptions: IHttpRequestOptions,
	): Promise<IHttpRequestOptions> => {
		assertUrlIsAllowed(requestOptions);

		// Defense in depth on newer n8n runtimes: core re-checks the domain on the
		// request and on every redirect hop, and the token never survives a
		// cross-origin redirect. Older runtimes ignore these fields.
		requestOptions.allowedDomains = ALLOWED_DOMAINS;
		requestOptions.sendCredentialsOnCrossOriginRedirect = false;

		requestOptions.headers = {
			...requestOptions.headers,
			Authorization: `Bearer ${credentials.accessToken as string}`,
		};

		return requestOptions;
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: `={{${BASE_URL_EXPRESSION}}}/v3`,
			url: '/projects',
			method: 'GET',
			qs: {
				limit: 1,
			},
		},
	};
}

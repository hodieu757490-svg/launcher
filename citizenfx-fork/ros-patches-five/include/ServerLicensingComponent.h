#pragma once

class ServerLicensingComponent : public fwRefCountable
{
public:
	ServerLicensingComponent(const std::string& key, const std::string& nucleusToken, const std::string& listingToken)
		: m_key(key), m_nucleusToken(nucleusToken), m_listingToken(listingToken)
	{
	}

	std::string GetLicenseKey() const { return m_key; }
	std::string GetLicenseKeyToken() const { return m_key; }
	std::string GetNucleusToken() const { return m_nucleusToken; }
	std::string GetListingToken() const { return m_listingToken; }

	void UpdateTokens(const std::string& keyToken, const std::string& nucleusToken, const std::string& listingToken)
	{
		m_key = keyToken;
		m_nucleusToken = nucleusToken;
		m_listingToken = listingToken;
	}

	void UpdateFakeToken(const std::string& token) { m_key = token; }

private:
	std::string m_key;
	std::string m_nucleusToken;
	std::string m_listingToken;
};

DECLARE_INSTANCE_TYPE(ServerLicensingComponent);

#define LICENSING_EP "https://portal-api.cfx.re/"

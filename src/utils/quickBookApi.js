import axios from "axios";


const proddUrl = "https://quickbooks.api.intuit.com";
const sandboxUrl = "https://sandbox-quickbooks.api.intuit.com";
const companyId = "9341452039062358";

const getAccessToken = async () => {
    const url = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
    const headers = {
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "application/json",
    }

    const data = {
        "grant_type": "client_credentials",
        "client_id": "ABVbu7o0MU5JJcKCeKGaCKsjx3i0YhXdxDn7WD875G22sf2SWC",
        "client_secret": "xpQ8UrgNd82AL8cd958pIyUoF9Et8M7SUPY5qYMQ",
        "scope": "com.intuit.quickbooks.accounting"
    }

    try {
        const response = await axios.post(url, data, { headers });
        return response.data;
    } catch (error) {
        console.log(error.response.data);
        return error.response.data;
    }

}

const getHeaders = async () => {
    const accessToken = await getAccessToken();
    const headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Authorization": `Bearer ${accessToken.access_token}`
    }

    return headers;

}

const createCustomer = async (userInfo, formData) => {
    const url = `${sandboxUrl}/v3/company/${companyId}/customer`;
    const headers = await getHeaders();

    const data = {
        "BillAddr": {
            "Line1": "",
            "City": "",
            "Country": "Nigeria",
            "PostalCode": ""
        },
        "Notes": "",
        "DisplayName": formData.bulding_id,
        "PrimaryEmailAddr": {
            "Address": userInfo.email
        }
    }

    try {
        const response = await axios.post(url, data, { headers });
        return response.data;
    } catch (error) {
        console.log(error.response.data);
        return error.response.data;
    }
}

const queryUserByBuildingId = async (buildingId) => {
    const url = `${sandboxUrl}/v3/company/${companyId}/query?query=select * from Customer where DisplayName='${buildingId}'`;
    const headers = await getHeaders();

    try {
        const response = await axios.get(url, { headers });
        return response.data;
    } catch (error) {
        console.log(error.response.data);
        return error.response.data;
    }
}

const createQuickBookInvoice = async (userInfo, formData) => {

    const url = `${sandboxUrl}/v3/company/${companyId}/invoice`;
    const headers = await getHeaders();

    let customer;
    let customerId;

    customer = await queryUserByBuildingId(formData.bulding_id);
    if (customer.QueryResponse.TotalCount === 0) {
        customer = await createCustomer(userInfo, formData);
        customerId = customer.Customer.Id;
    }else{
        customerId = customer.QueryResponse.Customer[0].Id;
    }

    const data = {
        "Line": [
            {
                "Description": "Services",
                "Amount": formData.total_amount,
                "DetailType": "SalesItemLineDetail",
                "SalesItemLineDetail": {
                    "ItemRef": {
                        "value": "1",
                        "name": "Services"
                    }
                }
            }
        ],
        "CustomerRef": {
            "value": customerId
        },
        "BillEmail": {
            "Address": userInfo.email
        }
    }

    try {
        const response = await axios.post(url, data, { headers });
        return response.data;
    } catch (error) {
        console.log(error.response.data);
        return error.response.data;
    }
}
const getInvoiceById = async (invoiceId) => {
    const url = `${sandboxUrl}/v3/company/${companyId}/invoice/${invoiceId}`;
    const headers = await getHeaders();

    try {
        const response = await axios.get(url, { headers });
        return response.data;
    } catch (error) {
        console.log(error.response.data);
        return error.response.data;
    }
}

const markInvoiceAsPaid = async (invoiceId) => {
    const url = `${sandboxUrl}/v3/company/${companyId}/invoice/${invoiceId}`;
    const headers = await getHeaders();

    const invoice = await getInvoiceById(invoiceId);

    const data = {
        "Id": invoice.Id,
        "SyncToken": invoice.SyncToken,
        "sparse": true,
        "Deposit": {
            "DepositToAccountRef": {
                "value": "1"
            },
            "TotalAmt": invoice.TotalAmt
        }
    }

    try {
        const response = await axios.post(url, data, { headers });
        return response.data;
    } catch (error) {
        console.log(error.response.data);
        return error.response.data;
    }

}

 const getServiceNameFromFormData = (formData) => {


 }
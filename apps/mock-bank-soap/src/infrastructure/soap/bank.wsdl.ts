/**
 * Hand-written WSDL for the simulator. Keeping it in TypeScript means the
 * built artefact needs no asset-copy step (unlike the ledger proto) and the
 * contract is visible next to the service that implements it.
 */
export const BANK_WSDL = `<?xml version="1.0" encoding="UTF-8"?>
<definitions name="BankService"
  targetNamespace="urn:nexapay:bank:v1"
  xmlns="http://schemas.xmlsoap.org/wsdl/"
  xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
  xmlns:tns="urn:nexapay:bank:v1"
  xmlns:xsd="http://www.w3.org/2001/XMLSchema">

  <types>
    <xsd:schema targetNamespace="urn:nexapay:bank:v1" elementFormDefault="qualified">
      <xsd:element name="GetAccountRequest">
        <xsd:complexType>
          <xsd:sequence>
            <xsd:element name="accountNumber" type="xsd:string"/>
          </xsd:sequence>
        </xsd:complexType>
      </xsd:element>
      <xsd:element name="GetAccountResponse">
        <xsd:complexType>
          <xsd:sequence>
            <xsd:element name="accountNumber" type="xsd:string"/>
            <xsd:element name="accountName" type="xsd:string"/>
            <xsd:element name="currency" type="xsd:string"/>
            <xsd:element name="balance" type="xsd:string"/>
            <xsd:element name="status" type="xsd:string"/>
          </xsd:sequence>
        </xsd:complexType>
      </xsd:element>

      <xsd:element name="SubmitTransferRequest">
        <xsd:complexType>
          <xsd:sequence>
            <xsd:element name="transferId" type="xsd:string"/>
            <xsd:element name="debitAccount" type="xsd:string"/>
            <xsd:element name="creditAccount" type="xsd:string"/>
            <xsd:element name="amount" type="xsd:string"/>
            <xsd:element name="currency" type="xsd:string"/>
            <xsd:element name="reference" type="xsd:string"/>
          </xsd:sequence>
        </xsd:complexType>
      </xsd:element>
      <xsd:element name="SubmitTransferResponse">
        <xsd:complexType>
          <xsd:sequence>
            <xsd:element name="transferId" type="xsd:string"/>
            <xsd:element name="bankReference" type="xsd:string"/>
            <xsd:element name="status" type="xsd:string"/>
            <xsd:element name="amount" type="xsd:string"/>
            <xsd:element name="currency" type="xsd:string"/>
            <xsd:element name="createdAt" type="xsd:string"/>
            <xsd:element name="replayed" type="xsd:boolean"/>
          </xsd:sequence>
        </xsd:complexType>
      </xsd:element>

      <xsd:element name="GetTransferStatusRequest">
        <xsd:complexType>
          <xsd:sequence>
            <xsd:element name="transferId" type="xsd:string"/>
          </xsd:sequence>
        </xsd:complexType>
      </xsd:element>
      <xsd:element name="GetTransferStatusResponse">
        <xsd:complexType>
          <xsd:sequence>
            <xsd:element name="transferId" type="xsd:string"/>
            <xsd:element name="bankReference" type="xsd:string"/>
            <xsd:element name="status" type="xsd:string"/>
            <xsd:element name="amount" type="xsd:string"/>
            <xsd:element name="currency" type="xsd:string"/>
            <xsd:element name="createdAt" type="xsd:string"/>
            <xsd:element name="replayed" type="xsd:boolean"/>
          </xsd:sequence>
        </xsd:complexType>
      </xsd:element>
    </xsd:schema>
  </types>

  <message name="GetAccountInput">
    <part name="parameters" element="tns:GetAccountRequest"/>
  </message>
  <message name="GetAccountOutput">
    <part name="parameters" element="tns:GetAccountResponse"/>
  </message>
  <message name="SubmitTransferInput">
    <part name="parameters" element="tns:SubmitTransferRequest"/>
  </message>
  <message name="SubmitTransferOutput">
    <part name="parameters" element="tns:SubmitTransferResponse"/>
  </message>
  <message name="GetTransferStatusInput">
    <part name="parameters" element="tns:GetTransferStatusRequest"/>
  </message>
  <message name="GetTransferStatusOutput">
    <part name="parameters" element="tns:GetTransferStatusResponse"/>
  </message>

  <portType name="BankPortType">
    <operation name="GetAccount">
      <input message="tns:GetAccountInput"/>
      <output message="tns:GetAccountOutput"/>
    </operation>
    <operation name="SubmitTransfer">
      <input message="tns:SubmitTransferInput"/>
      <output message="tns:SubmitTransferOutput"/>
    </operation>
    <operation name="GetTransferStatus">
      <input message="tns:GetTransferStatusInput"/>
      <output message="tns:GetTransferStatusOutput"/>
    </operation>
  </portType>

  <binding name="BankBinding" type="tns:BankPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="GetAccount">
      <soap:operation soapAction="urn:nexapay:bank:v1/GetAccount"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
    <operation name="SubmitTransfer">
      <soap:operation soapAction="urn:nexapay:bank:v1/SubmitTransfer"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
    <operation name="GetTransferStatus">
      <soap:operation soapAction="urn:nexapay:bank:v1/GetTransferStatus"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>

  <service name="BankService">
    <port name="BankPort" binding="tns:BankBinding">
      <soap:address location="http://127.0.0.1:4011/bank/soap"/>
    </port>
  </service>
</definitions>
`;

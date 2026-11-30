"""End-to-end test of the S/4HANA writeback governance (sql/ontology/10_s4_writeback.sql).

Builds a mitigation plan (PLAN_CONTRACT.md shape) for the failure of Crescent Pacific
Components Inc. (golden id 186893310): each of its open CP-MOTOR lines moves to the
contracted alternate from V_ALTERNATE_SUPPLIER, plus a payment block on the sanctioned
Falcon Precision Metals GmbH (419129882). Runs it through propose -> approve -> post
-> reverse and checks that every refusal leaves the simulated S/4HANA untouched.
Resets the demo first and last, so it is safe to rerun.

    python3 tools/test_s4_writeback.py
"""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from sf_conn import connect  # noqa: E402

FAILED, SANCTIONED = "186893310", "419129882"
REQUESTER = "Elena Ruiz (Category Manager)"
APPROVER = "Marcus Webb (Procurement Director)"
ACKS = json.dumps(["reviewed", "transactional", "recorded"])
failures = []


def check(name, cond, detail=""):
    print(f"{'PASS' if cond else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not cond else ""))
    if not cond:
        failures.append(name)


def build_plan(c):
    """One reroute per (plant, material group) line of the failed supplier that has a contracted alternate."""
    c.execute("""
      WITH lines AS (
        SELECT h.GOLDEN_SUPPLIER_ID AS SUP, MAX(h.SUPPLIER_NAME) AS SUP_NAME, i.WERKS, h.BUKRS, i.MATKL, SUM(i.OPEN_COMMITMENT_USD) AS OPEN_USD
          FROM S4_PO_ITEM i JOIN S4_PO_HEADER h ON h.EBELN = i.EBELN
         WHERE h.GOLDEN_SUPPLIER_ID = %s AND i.OPEN_COMMITMENT_USD > 0 AND i.LOEKZ = ''
         GROUP BY 1, 3, 4, 5)
      SELECT l.SUP, l.SUP_NAME, l.WERKS, l.BUKRS, l.MATKL, l.OPEN_USD,
             a.GOLDEN_SUPPLIER_ID, a.SUPPLIER_NAME, a.CONTRACT_ID, a.RENEWAL_NEEDED, a.HEADROOM_USD_MONTH
        FROM lines l JOIN MFG_PROCURE_TO_PAY.ONTOLOGY.V_ALTERNATE_SUPPLIER a
          ON a.MATERIAL_GROUP = l.MATKL AND a.COMPANY_CODE = l.BUKRS AND a.GOLDEN_SUPPLIER_ID <> l.SUP AND NOT a.SANCTIONS_HIT
      QUALIFY ROW_NUMBER() OVER (PARTITION BY l.WERKS, l.MATKL ORDER BY a.HEADROOM_USD_MONTH DESC) = 1
       ORDER BY l.BUKRS, l.WERKS""", (FAILED,))
    reroutes = []
    for sup, sup_name, werks, bukrs, matkl, open_usd, to, to_name, k, renew, head in c.fetchall():
        moved = round(min(float(open_usd), float(head)), 2)
        reroutes.append({
            "line_id": f"{sup}>{werks}>{matkl}", "flow_id": f"SUP-{sup}>PLT-{werks}",
            "fromSupplierId": sup, "fromSupplierName": sup_name, "toSupplierId": to, "toSupplierName": to_name,
            "plant": werks, "companyCode": bukrs, "materialGroup": matkl, "materialGroupText": matkl, "category": "",
            "contractId": k, "renewalNeeded": bool(renew), "monthlyValueMoved": moved, "openCommitmentMoved": moved, "share": 1})
    c.execute("SELECT ARRAY_AGG(BUKRS) WITHIN GROUP (ORDER BY BUKRS), MAX(NAME1) FROM S4_SUPPLIER_COMPANY WHERE GOLDEN_SUPPLIER_ID = %s", (SANCTIONED,))
    ccs, name = c.fetchone()
    blocks = [{"supplierId": SANCTIONED, "supplierName": name, "reason": "SANCTIONS", "openApUsd": 0, "companyCodes": json.loads(ccs)}]
    return {"scenario": "Crescent Pacific Components failure + sanctions screen", "reroutes": reroutes,
            "paymentBlocks": blocks, "unmitigable": [], "summary": {}}


def main():
    c = connect().cursor()
    c.execute("USE SCHEMA MFG_PROCURE_TO_PAY.S4_WRITEBACK")
    c.execute("USE SECONDARY ROLES ALL")
    c.execute("CALL SP_RESET_DEMO()")

    def call(sql, *args):
        c.execute(sql, args)
        v = c.fetchone()[0]
        try:
            return json.loads(v)
        except (TypeError, ValueError):
            return v

    def state():
        c.execute("SELECT HASH_AGG(EBELN, EBELP, LOEKZ) FROM S4_PO_ITEM WHERE EBELN IN (SELECT EBELN FROM S4_PO_HEADER WHERE CR_ID IS NULL)")
        items = c.fetchone()[0]
        c.execute("SELECT HASH_AGG(GOLDEN_SUPPLIER_ID, BUKRS, ZAHLS) FROM S4_SUPPLIER_COMPANY")
        lfb1 = c.fetchone()[0]
        c.execute("SELECT COUNT(*) FROM S4_PO_HEADER WHERE CR_ID IS NOT NULL AND STATUS = 'ACTIVE'")
        return items, lfb1, c.fetchone()[0]

    plan = build_plan(c)
    n_rr = len(plan["reroutes"])
    c.execute("""SELECT COUNT(*) FROM S4_PO_ITEM i JOIN S4_PO_HEADER h ON h.EBELN = i.EBELN
                  WHERE h.GOLDEN_SUPPLIER_ID = %s AND i.OPEN_COMMITMENT_USD > 0 AND i.LOEKZ = ''
                    AND i.WERKS || '>' || i.MATKL IN (SELECT VALUE:plant::STRING || '>' || VALUE:materialGroup::STRING
                                                       FROM TABLE(FLATTEN(PARSE_JSON(%s):reroutes)))""", (FAILED, json.dumps(plan)))
    n_del = c.fetchone()[0]
    n_blk = len(plan["paymentBlocks"][0]["companyCodes"])
    print(f"plan: {n_rr} reroutes ({', '.join(r['plant'] + '->' + r['toSupplierName'][:12] for r in plan['reroutes'])}), "
          f"{n_del} PO items to flag, payment block in {n_blk} company codes")
    check("plan has reroutes and a payment block", n_rr > 0 and n_blk > 0)

    seed = state()
    r = call("CALL SP_PROPOSE_P2P_CR(PARSE_JSON(%s), %s, %s)", json.dumps(plan), REQUESTER, "test")
    cr = r.get("cr_id")
    check("propose creates a change request", bool(cr), r)
    check(f"{n_rr} create-PO + {n_del} deletion flags + {n_blk} payment blocks",
          (r.get("create_po"), r.get("flag_deletion"), r.get("payment_blocks")) == (n_rr, n_del, n_blk), r)
    c.execute("SELECT CR_ITEM, OPERATION, OBJECT_KEY, VALUE_AFTER, ELIGIBLE, CRITERIA FROM CR_ITEM WHERE CR_ID = %s ORDER BY CR_ITEM", (cr,))
    items = c.fetchall()
    for it in items:
        if it[1] != "FLAG_PO_ITEM_DELETION" or it[0] <= 3:
            print("      ", it[:5], "" if it[4] else [x["criterion"] for x in json.loads(it[5]) if not x["pass"]])
    check("every item eligible", all(i[4] for i in items), [i[:3] for i in items if not i[4]])
    check("propose writes nothing to S/4", state() == seed)

    check("post refused before approval", "error" in call("CALL SP_POST_CR(%s)", cr))
    flag = next(i for i in items if i[1] == "FLAG_PO_ITEM_DELETION")
    po, ebelp = flag[2].split("/")
    check("Action procedure refuses when called directly",
          str(call("CALL S4_FLAG_PO_ITEM_DELETION(%s, %s, %s, %s)", cr, flag[0], po, int(ebelp))).startswith("REFUSED"))
    check("self-approval refused (segregation of duties)",
          "error" in call("CALL SP_DECIDE_CR(%s, 'APPROVE', %s, PARSE_JSON(%s), 'POST TO S4HANA', '')", cr, REQUESTER, ACKS))
    check("missing acknowledgement refused",
          "error" in call("CALL SP_DECIDE_CR(%s, 'APPROVE', %s, PARSE_JSON(%s), 'POST TO S4HANA', '')", cr, APPROVER, '["reviewed"]'))
    check("approval without the confirmation phrase refused",
          "error" in call("CALL SP_DECIDE_CR(%s, 'APPROVE', %s, PARSE_JSON(%s), '', '')", cr, APPROVER, ACKS))
    check("wrong confirmation phrase refused",
          "error" in call("CALL SP_DECIDE_CR(%s, 'APPROVE', %s, PARSE_JSON(%s), 'post to s4', '')", cr, APPROVER, ACKS))
    check("refusals left S/4 unchanged", state() == seed)

    check("approve by a second person", call("CALL SP_DECIDE_CR(%s, 'APPROVE', %s, PARSE_JSON(%s), 'POST TO S4HANA', 'Supplier failure')",
                                             cr, APPROVER, ACKS).get("status") == "APPROVED")
    total = n_rr + n_del + n_blk
    p = call("CALL SP_POST_CR(%s)", cr)
    check(f"post ({total} items)", p.get("status") == "POSTED" and p.get("posted") == total, p)

    c.execute("""SELECT COUNT(*), ROUND(SUM(i.NETWR_USD)) FROM S4_PO_HEADER h JOIN S4_PO_ITEM i ON i.EBELN = h.EBELN
                  WHERE h.CR_ID = %s AND h.STATUS = 'ACTIVE' AND h.EBELN LIKE '459%%'""", (cr,))
    cnt, val = c.fetchone()
    check(f"{n_rr} purchase orders created in the 459xxxxxxx range", cnt == n_rr)
    check("PO value equals the open commitment moved", val == round(sum(r["openCommitmentMoved"] for r in plan["reroutes"])), (val,))
    c.execute("""SELECT COUNT(*) FROM S4_PO_ITEM i JOIN S4_PO_HEADER h ON h.EBELN = i.EBELN
                  WHERE h.GOLDEN_SUPPLIER_ID = %s AND i.LOEKZ = 'L'""", (FAILED,))
    check(f"{n_del} PO items of the failed supplier flagged for deletion", c.fetchone()[0] == n_del)
    c.execute("SELECT COUNT_IF(ZAHLS = 'A'), COUNT(*) FROM S4_SUPPLIER_COMPANY WHERE GOLDEN_SUPPLIER_ID = %s", (SANCTIONED,))
    check("sanctioned supplier blocked for payment in every company code", c.fetchone() == (n_blk, n_blk))
    c.execute("SELECT COUNT(*), COUNT(DISTINCT USERNAME), MAX(USERNAME) FROM S4_CHANGE_DOCUMENT WHERE CR_ID = %s", (cr,))
    docs = c.fetchone()
    check("change documents under the approver's name (2 per PO, 1 per flag and block)",
          docs[0] == 2 * n_rr + n_del + n_blk and docs[1:] == (1, APPROVER), docs)
    c.execute("SELECT SERVICE, METHOD, HTTP_STATUS, COUNT(*) FROM S4_API_OUTBOX WHERE CR_ID = %s GROUP BY 1, 2, 3 ORDER BY 1, 2", (cr,))
    out = c.fetchall()
    check("OData outbox: POST A_PurchaseOrder 201, PATCH A_PurchaseOrderItem 204, PATCH A_SupplierCompany 204",
          out == [("API_BUSINESS_PARTNER", "PATCH", 204, n_blk), ("API_PURCHASEORDER_PROCESS_SRV", "PATCH", 204, n_del),
                  ("API_PURCHASEORDER_PROCESS_SRV", "POST", 201, n_rr)], out)
    check("posting twice refused", "error" in call("CALL SP_POST_CR(%s)", cr))
    check("Action procedure refuses a replay after posting",
          str(call("CALL S4_FLAG_PO_ITEM_DELETION(%s, %s, %s, %s)", cr, flag[0], po, int(ebelp))).startswith("REFUSED"))

    check("reverse", call("CALL SP_REVERSE_CR(%s, %s)", cr, APPROVER).get("status") == "REVERSED")
    check("reversal restores PO items and payment blocks and deletes the new POs", state() == seed, f"{state()} vs {seed}")
    c.execute("SELECT COUNT(*) FROM S4_CHANGE_DOCUMENT WHERE CR_ID = %s AND TCODE = 'REVERSAL'", (cr,))
    check("reversal change documents recorded", c.fetchone()[0] == n_rr + n_del + n_blk)
    c.execute("SELECT COUNT(*) FROM TABLE(FLATTEN(PARSE_JSON(%s)))", (json.dumps(call("CALL FIND_ACTIONS_FOR_ENTITY('Procure to Pay.Purchase Order Line')")),))
    check("ontology: 3 Actions act on Purchase Order Line", c.fetchone()[0] == 3)

    c.execute("CALL SP_RESET_DEMO()")
    print(f"\n{len(failures)} failure(s)" if failures else "\nall checks passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()

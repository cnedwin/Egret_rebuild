// SPDX-License-Identifier: Apache-2.0
//! The purchase, entitlement and spend are server records, never client save
//! data. Every mutation holds the account row lock, including across workers.
use super::*;
use tokio_postgres::Transaction;

const SCHEMA: &str = r#"
SELECT pg_advisory_xact_lock(1701278323, 9);
CREATE TABLE IF NOT EXISTS public.egs_apple_accounts (
  scope text COLLATE "C" NOT NULL,
  player text COLLATE "C" NOT NULL,
  token text NOT NULL,
  PRIMARY KEY(scope, player), UNIQUE(scope, token)
);
CREATE TABLE IF NOT EXISTS public.egs_apple_originals (
  scope text COLLATE "C" NOT NULL,
  original text NOT NULL,
  player text COLLATE "C" NOT NULL,
  kind text NOT NULL, product text COLLATE "C" NOT NULL,
  PRIMARY KEY(scope, original),
  FOREIGN KEY(scope, player) REFERENCES public.egs_apple_accounts
);
CREATE TABLE IF NOT EXISTS public.egs_apple_orders (
  scope text COLLATE "C" NOT NULL, id text NOT NULL, original text NOT NULL,
  player text COLLATE "C" NOT NULL, product text COLLATE "C" NOT NULL,
  kind text NOT NULL, quantity int NOT NULL CHECK(quantity BETWEEN 1 AND 10),
  purchased bigint NOT NULL, expires bigint, signed_at bigint NOT NULL,
  revoked boolean NOT NULL,
  PRIMARY KEY(scope, id),
  FOREIGN KEY(scope, original) REFERENCES public.egs_apple_originals
);
CREATE INDEX IF NOT EXISTS egs_apple_player_orders
  ON public.egs_apple_orders(scope, player, original, purchased DESC);
CREATE TABLE IF NOT EXISTS public.egs_apple_spends (
  scope text COLLATE "C" NOT NULL, player text COLLATE "C" NOT NULL,
  request text COLLATE "C" NOT NULL, product text COLLATE "C" NOT NULL,
  quantity int NOT NULL CHECK(quantity>0),
  PRIMARY KEY(scope, player, request),
  FOREIGN KEY(scope, player) REFERENCES public.egs_apple_accounts
);
"#;

pub(super) async fn initialize(db: &Saves) -> Result<()> {
    db.run(async |tx| {
        tx.batch_execute(SCHEMA).await?;
        Ok(())
    })
    .await
    .map_err(|_| anyhow::anyhow!("StoreKit ledger unavailable"))
}

fn identifier() -> String {
    let mut bytes = rand::random::<[u8; 16]>();
    bytes[6] = (bytes[6] & 15) | 0x40;
    bytes[8] = (bytes[8] & 63) | 0x80;
    let hex = format!("{:032x}", u128::from_be_bytes(bytes));
    format!(
        "{}-{}-{}-{}-{}",
        &hex[..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..]
    )
}

// An unsigned lookup cannot spend an Apple API request on an unknown order.
// Only an authenticated administrator may omit the player on a refresh. New
// orders must use the player's own token and a valid signed device receipt.
pub(super) async fn owner(
    db: &Saves,
    scope: &str,
    player: Option<&str>,
    order: &Lookup,
) -> Result<(String, String), Status> {
    db.run(async |tx| {
        let row = if order.jws.is_none() {
            tx.query_opt(
                "SELECT a.player,a.token FROM public.egs_apple_accounts a
                JOIN public.egs_apple_orders o USING(scope,player)
                WHERE o.scope=$1 AND o.id=$2 AND o.product=$3
                AND ($4::text IS NULL OR o.player=$4)",
                &[&scope, &order.transaction, &order.product, &player],
            )
            .await?
        } else if let Some(player) = player {
            tx.query_opt(
                "SELECT player,token FROM public.egs_apple_accounts WHERE scope=$1 AND player=$2",
                &[&scope, &player],
            )
            .await?
        } else {
            return Ok(Err(Status::FORBIDDEN));
        };
        Ok(row.map(|r| (r.get(0), r.get(1))).ok_or(Status::NOT_FOUND))
    })
    .await?
}

pub(super) async fn apply(
    db: &Saves,
    namespace: &str,
    scope: &str,
    cfg: &Config,
    player: &str,
    device: Option<&str>,
    action: Action,
) -> Reply {
    db.run(async |client| {
        let tx = client.transaction().await?;
        if let Some(device) = device
            && tx
                .query_opt(
                    "SELECT 1 FROM public.egs_lobby_devices
            WHERE namespace=$1 AND player_id=$2 AND device_id=$3 FOR KEY SHARE",
                    &[&namespace, &player, &device],
                )
                .await?
                .is_none()
        {
            return Ok(Err(Status::UNAUTHORIZED));
        }
        if matches!(action, Action::Account | Action::List) {
            tx.execute(
                "INSERT INTO public.egs_apple_accounts(scope,player,token)
                VALUES($1,$2,$3) ON CONFLICT(scope,player) DO NOTHING",
                &[&scope, &player, &identifier()],
            )
            .await?;
        }
        let Some(row) = tx
            .query_opt(
                "SELECT token FROM public.egs_apple_accounts
            WHERE scope=$1 AND player=$2 FOR UPDATE",
                &[&scope, &player],
            )
            .await?
        else {
            return Ok(Err(Status::NOT_FOUND));
        };
        let token: &str = row.try_get(0)?;
        let result = match action {
            Action::Account => Ok(
                json!({"appAccountToken":token,"environment":cfg.environment,
                "products":cfg.products.keys().collect::<Vec<_>>()}),
            ),
            Action::Record(ref order) => {
                if !order.app_account_token.eq_ignore_ascii_case(token) {
                    return Ok(Err(Status::FORBIDDEN));
                }
                record(&tx, scope, player, order).await?
            }
            Action::List => Ok(list(&tx, scope, player, cfg).await?),
            Action::Consume(ref spend) => consume(&tx, scope, player, spend).await?,
        };
        if result.is_ok() {
            tx.commit().await?;
        } else {
            tx.rollback().await?;
        }
        Ok(result)
    })
    .await?
}

async fn record(tx: &Transaction<'_>, scope: &str, player: &str, p: &Purchase) -> Result<Reply> {
    let original = &p.original_transaction_id;
    let id = &p.transaction_id;
    let first = tx
        .execute(
            "INSERT INTO public.egs_apple_originals(scope,original,player,kind,product)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
            &[&scope, original, &player, &p.kind, &p.product_id],
        )
        .await?
        == 1;
    if !first
        && tx
            .query_opt(
                "SELECT 1 FROM public.egs_apple_originals
        WHERE scope=$1 AND original=$2 AND player=$3 AND kind=$4 AND
        (product=$5 OR kind='Auto-Renewable Subscription')",
                &[&scope, original, &player, &p.kind, &p.product_id],
            )
            .await?
            .is_none()
    {
        return Ok(Err(Status::CONFLICT));
    }
    let inserted = tx
        .execute(
            "INSERT INTO public.egs_apple_orders
        (scope,id,original,player,product,kind,quantity,purchased,expires,signed_at,revoked)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING",
            &[
                &scope,
                id,
                original,
                &player,
                &p.product_id,
                &p.kind,
                &p.quantity,
                &p.purchase_date,
                &p.expires_date,
                &p.signed_date,
                &p.revoked(),
            ],
        )
        .await?
        == 1;
    // Reject stale Apple replies. Revocation wins a tie. Only a strictly newer
    // server-signed lookup may restore an order after a REFUND_REVERSED event.
    if !inserted
        && tx
            .execute(
                "UPDATE public.egs_apple_orders SET signed_at=$9,
        revoked=$10 OR (revoked AND signed_at=$9), expires=$11 WHERE scope=$1 AND id=$2 AND original=$3
        AND player=$4 AND product=$5 AND kind=$6 AND quantity=$7 AND purchased=$8
        AND signed_at <= $9",
                &[
                    &scope,
                    id,
                    original,
                    &player,
                    &p.product_id,
                    &p.kind,
                    &p.quantity,
                    &p.purchase_date,
                    &p.signed_date,
                    &p.revoked(),
                    &p.expires_date,
                ],
            )
            .await?
            != 1
    {
        return Ok(Err(Status::CONFLICT));
    }
    let latest = tx
        .query_one(
            "SELECT id, NOT revoked AND
        (expires IS NULL OR expires>extract(epoch FROM clock_timestamp())*1000)
        AND NOT (kind='Non-Consumable' AND bool_or(revoked) OVER ())
        FROM public.egs_apple_orders WHERE scope=$1 AND player=$2 AND original=$3
        ORDER BY purchased DESC, length(id) DESC, id DESC LIMIT 1",
            &[&scope, &player, original],
        )
        .await?;
    let active = latest.try_get::<_, &str>(0)? == id && latest.try_get::<_, bool>(1)?;
    let granted = active && inserted && (p.kind != UNLOCK || first);
    Ok(Ok(
        json!({"transactionID":id,"originalTransactionID":original,"productID":p.product_id,
        "active":active,"granted":granted,"finish":true,"environment":p.environment,
        "expiresDate":p.expires_date,"quantity":p.quantity,"type":p.kind}),
    ))
}

// Negative net credit records a refund after consumption. A subsequent purchase
// settles it before the player can spend again. No client-provided balance exists.
async fn balances(
    tx: &Transaction<'_>,
    scope: &str,
    player: &str,
) -> Result<BTreeMap<String, i64>> {
    let rows=tx.query("SELECT product,sum(units) FROM (
        SELECT product,CASE WHEN revoked THEN 0 ELSE quantity END AS units FROM public.egs_apple_orders
        WHERE scope=$1 AND player=$2 AND kind='Consumable'
        UNION ALL SELECT product,-quantity FROM public.egs_apple_spends WHERE scope=$1 AND player=$2
        ) ledger GROUP BY product",&[&scope,&player]).await?;
    Ok(rows.into_iter().map(|r| (r.get(0), r.get(1))).collect())
}

async fn consume(tx: &Transaction<'_>, scope: &str, player: &str, spend: &Spend) -> Result<Reply> {
    let mut balance = *balances(tx, scope, player)
        .await?
        .get(&spend.product)
        .unwrap_or(&0);
    let prior = tx
        .query_opt(
            "SELECT product,quantity FROM public.egs_apple_spends
        WHERE scope=$1 AND player=$2 AND request=$3",
            &[&scope, &player, &spend.request],
        )
        .await?;
    if let Some(row) = &prior {
        if row.try_get::<_, &str>(0)? != spend.product
            || row.try_get::<_, i32>(1)? != spend.quantity
        {
            return Ok(Err(Status::CONFLICT));
        }
    } else {
        balance -= i64::from(spend.quantity);
        if balance < 0 {
            return Ok(Err(Status::CONFLICT));
        }
        tx.execute(
            "INSERT INTO public.egs_apple_spends(scope,player,request,product,quantity)
            VALUES($1,$2,$3,$4,$5)",
            &[
                &scope,
                &player,
                &spend.request,
                &spend.product,
                &spend.quantity,
            ],
        )
        .await?;
    }
    Ok(Ok(
        json!({"productID":spend.product,"balance":balance,"spent":prior.is_none()}),
    ))
}

async fn list(tx: &Transaction<'_>, scope: &str, player: &str, cfg: &Config) -> Result<Value> {
    let rows=tx.query("SELECT DISTINCT ON(product) id,original,product,expires,kind
        FROM (SELECT DISTINCT ON(original) *,bool_or(revoked) OVER (PARTITION BY original) AS any_refund
              FROM public.egs_apple_orders WHERE scope=$1 AND player=$2 AND kind<>'Consumable'
              ORDER BY original,purchased DESC,length(id) DESC,id DESC) current_order
        WHERE NOT revoked AND NOT (kind='Non-Consumable' AND any_refund)
        AND (expires IS NULL OR expires>extract(epoch FROM clock_timestamp())*1000)
        ORDER BY product,purchased DESC",&[&scope,&player]).await?;
    let mut items = Vec::new();
    for row in rows {
        let product: &str = row.try_get(2)?;
        if cfg.products.get(product).map(String::as_str) == Some(row.try_get::<_, &str>(4)?) {
            items.push(json!({"transactionID":row.try_get::<_,&str>(0)?,
                "originalTransactionID":row.try_get::<_,&str>(1)?,"productID":product,
                "expiresDate":row.try_get::<_,Option<i64>>(3)?}));
        }
    }
    let mut units = balances(tx, scope, player).await?;
    units.retain(|id, _| cfg.products.get(id).is_some_and(|t| t == CONSUMABLE));
    Ok(json!({"environment":cfg.environment,"entitlements":items,"balances":units}))
}

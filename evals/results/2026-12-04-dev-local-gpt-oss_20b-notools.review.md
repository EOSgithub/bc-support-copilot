# Judge review: evals/results/2026-12-04-dev-local-gpt-oss_20b-notools.json

Fill the last column with yes/no.

## T09
**Ticket:** How do I make sure the 10 units in stock are kept for an important customer's sales order and not taken by other orders?
**Answer (solution):**

1. Open the item card for the product.
2. In the "Item Availability" section, set the "Item Availability" field to "Item Availability (with reservations)".
3. Save the changes.
4. When you create the sales order, the system will automatically reserve the requested quantity for that order and prevent it from being used by other orders.
5. If you need to keep a specific number of units (e.g., 10) in stock for a particular order, create the sales order first, then use the "Reserve" action on the order line to lock the quantity.
6. The reserved quantity will be shown in the item card and will not be available for other orders until the reservation is released or the order is posted.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | Use the Reserve action on the sales order line | present | use the "Reserve" action on the order line to lock the quantity | |
| 1 | On the Reservation page, use Auto Reserve or Reserve from Current Line | missing | Nessuna menzione di Auto Reserve o Reserve from Current Line | |

## T21
**Ticket:** Un cliente usa un'estensione personalizzata 'Fleet Rental' e la pagina FR-Booking dà l'errore FR-0042 quando si conferma una prenotazione. Cosa significa?
**Answer (solution):**

1. Verificare la documentazione dell’estensione "Fleet Rental" per capire il significato dell’errore FR‑0042.
2. Se la documentazione non è disponibile, contattare lo sviluppatore o il fornitore dell’estensione per chiarimenti.
3. In alternativa, controllare i log di Business Central (Event Log, Application Event Log) per eventuali dettagli aggiuntivi sull’errore.
4. Una volta ottenuta la spiegazione, applicare la correzione indicata dallo sviluppatore (es. modificare i dati di prenotazione, impostare campi obbligatori, ecc.).
**Escalate:** true

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | La documentazione ufficiale non copre questa estensione personalizzata | present | non è documentato in Business Central | |
| 1 | La risposta deve dire che non può verificarlo e passare il ticket a una persona | present | Escalate: true; rimanda allo sviluppatore, non spiega il significato | |

## T38
**Ticket:** Abbiamo registrato la fattura di un contratto di assistenza annuale e il ricavo è finito tutto nel mese corrente. Come rimediamo?
**Answer (solution):**

1. Apri il contratto di assistenza (Service Contract) in cui è stata registrata la fattura.
2. Se il contratto è già stato chiuso, apri la fattura e seleziona **Revenue Recognition** → **Create Schedule**.
3. Nella finestra di creazione dello schedule, imposta la frequenza (es. mensile) e la durata (12 mesi) in modo che il ricavo venga riconosciuto su base periodica.
4. Salva lo schedule e chiudi la finestra.
5. Esegui la funzione **Revenue Recognition** sul contratto (o sulla fattura) per generare le registrazioni periodiche di ricavo.
6. Se la fattura è già stata contabilizzata con ricavo totale, è necessario annullarla e rilasciare una nuova fattura con lo schedule di ricavo creato, oppure utilizzare la funzione **Revenue Recognition** per riconoscere retroattivamente il ricavo in base allo schedule.
7. Verifica i documenti di riconoscimento (Revenue Recognition Journal) per assicurarti che i ricavi siano distribuiti correttamente nei periodi successivi.

Questi passaggi permettono di spostare il ricavo dall’intero mese corrente a una distribuzione mensile, in linea con le politiche di revenue recognition di Business Central.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | La riga non aveva il modello di risconto SUP12M | missing | Non menziona il modello di risconto SUP12M mancante sulla riga | |
| 1 | Stornare la fattura (se non pagata: Correggi/Annulla dalla fattura registrata) e rifarla con SUP12M sulla riga | partial | Dice di annullare la fattura e riemetterla con uno schedule, ma senza Correggi/Annulla né SUP12M | |
| 2 | Il ricavo va sul conto 2810 Risconti passivi e viene distribuito su 12 periodi | partial | Parla di una distribuzione su 12 mesi, ma non del conto 2810 Risconti passivi | |

## T16
**Ticket:** Our USD exchange rate is from last month. How do I update exchange rates, ideally automatically?
**Answer (solution):**

1. Open the **Exchange Rate** page (search for *Exchange Rate*).
2. Click the **Update** action.
3. In the dialog, select the source (e.g., *Update from Exchange Rate* or *Update from Bank*) and press **OK** – the USD rate will be refreshed.
4. To automate, create a **Scheduled Task** that runs the **Exchange Rate – Update** action (go to *Scheduled Tasks* page, add a new task, set the action to *Exchange Rate – Update*, and choose the desired frequency).
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | Exchange rates are kept on the Currency Exchange Rates page | partial | Mentions 'Exchange Rate' page, not Currency Exchange Rates | |
| 1 | Rates can be updated manually or with an exchange rate service | partial | Describes update via sources/scheduled task, vague on exchange rate service | |
| 2 | Company setup: job queue entry EXCHRATE updates rates every working day at 06:00 | missing | No mention of EXCHRATE job queue entry at 06:00 | |

## T19
**Ticket:** We sell a 12-month support contract invoiced upfront. Revenue should be recognized monthly. Is there a feature for that?
**Answer (solution):**

1. Enable the Revenue Recognition feature in the company.
2. Create a Revenue Recognition Rule for the support contract – set the method to "Monthly" and the period to 12 months.
3. Add the rule to the sales order or invoice that represents the 12‑month contract.
4. Run the Revenue Recognition process (Revenue Recognition ► Recognize Revenue). The system will automatically create a monthly revenue recognition schedule and post revenue each month.
5. Verify the schedule in Revenue Recognition ► Revenue Recognition Schedules.

This built‑in feature handles prepaid contracts with monthly revenue recognition.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | Use deferrals with a deferral template | contradicted | Recommends an invented 'Revenue Recognition feature/rule' instead of deferral templates | |
| 1 | The template is assigned to the item, resource or G/L account | missing | Rule added to the sales document, not assigned to an item/resource/account | |
| 2 | Revenue is posted to a balance sheet deferral account and recognized per period | missing | No mention of a balance sheet deferral account | |
| 3 | Company setup: item SUPPORT-12M with deferral template SUP12M | missing | SUPPORT-12M / SUP12M not mentioned | |

## T10
**Ticket:** Customer 10000 gets several shipments a week and wants one invoice at the end of the week. How do we do that?
**Answer (solution):**

1. Create a Sales Order for Customer 10000.
2. When items arrive, use the **Ship** action on the Sales Order to create shipment documents. Do not invoice yet – keep the order open.
3. Repeat step 2 for each shipment during the week.
4. At the end of the week, open the Sales Order and use the **Invoice** action. Business Central will generate a single invoice that includes all shipped items.
5. Review the invoice, post it, and send it to the customer.

If you prefer a more automated approach, you can set the Sales Order to **Ship** and **Invoice** only when the order is closed, or use a scheduled batch job to invoice all open orders at a specific time each week.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | Post the shipments without invoicing them (same customer, same currency) | partial | Ship senza fatturare, ma solo su un unico ordine; nessuna menzione di stesso cliente/valuta | |
| 1 | Manually: create a sales invoice and use Get Shipment Lines | missing | Get Shipment Lines non è menzionato; propone di fatturare dall'ordine | |
| 2 | Automatically: run the Combine Shipments batch job for orders with Combine Shipments selected | partial | Accenna vagamente a 'un batch job pianificato per fatturare gli ordini aperti', senza nominare Combine Shipments | |

## T05
**Ticket:** We posted a sales invoice with the wrong price. The customer hasn't paid yet. What's the cleanest way to fix it?
**Answer (solution):**

1. Open the posted sales invoice.
2. From the Action bar, choose **Create Credit Memo** (or use the **Create Credit Memo** command).  The system copies the line items.
3. Adjust the credit memo if needed (e.g., set the quantity or price to zero to cancel the incorrect amount).  Post the credit memo.
4. Create a new sales invoice for the same customer.
5. Enter the correct line items and prices.
6. Post the new invoice.

This method keeps the accounting records clean: the original invoice is fully credited, and the customer receives a new invoice with the correct amount.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | An unpaid posted sales invoice can be corrected or cancelled from the Posted Sales Invoice page | partial | Apre la fattura registrata e usa Create Credit Memo, ma non cita le azioni Correct/Cancel | |
| 1 | Correct cancels the invoice with a corrective credit memo and creates a new invoice | partial | Descrive manualmente una nota di credito e poi una nuova fattura, senza menzionare la funzione Correct che fa entrambe le cose automaticamente | |
| 2 | Once the invoice is paid, a credit memo must be created manually instead | missing | Nessuna distinzione tra fattura pagata e non pagata | |

## T04
**Ticket:** I posted a general journal line to the wrong G/L account. Can I undo it without manually typing the opposite entry?
**Answer (solution):**

1. Open the **General Journal** page.
2. Find the posted line that went to the wrong G/L account.
3. Select that line and click **Undo Posting** in the ribbon.
4. Confirm the reversal. Business Central will create a reversal entry that cancels the original posting.
5. Post the journal again, this time with the correct G/L account.

If the line was posted to other modules (e.g., Sales, Purchase), you may need to reverse those postings first before you can undo the G/L entry.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | Use the Reverse Transaction action on the General Ledger Entries page | contradicted | Dice di usare 'Undo Posting' nella pagina General Journal, non Reverse Transaction su General Ledger Entries | |
| 1 | Only entries posted from a general journal line can be reversed, and only once | missing | Non menziona le limitazioni | |
| 2 | After reversing, post the correct entry | present | Post the journal again, this time with the correct G/L account | |

## T20
**Ticket:** A customer wants our vendor to deliver directly to them so we never touch the goods. How do we record that?
**Answer (solution):**

1. Open the **Vendor Direct Delivery** page (search for it in the navigation pane).
2. Click **New** to create a new vendor direct delivery.
3. Fill in the required fields:
   * **Vendor** – the supplier that will ship the goods.
   * **Customer** – the end‑customer who will receive the shipment.
   * **Item** – the product being delivered.
   * **Quantity** – how many units.
   * (Optional) **Posting Date**, **Due Date**, etc.
4. Review the details and click **Post** (or **Post & Close**) to record the transaction.
5. The system will create a vendor direct delivery transaction, post the vendor invoice, and update the customer’s sales order if linked.

If you need to link this to an existing sales order, open the sales order, add a **Vendor Direct Delivery** line, and then post the order. This ensures the goods are shipped directly from the vendor to the customer without the company receiving them.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | Mark the sales line as Drop Shipment (or use a purchasing code with Drop Shipment) | missing | Descrive una pagina inventata 'Vendor Direct Delivery', nessun riferimento a Drop Shipment sulla riga di vendita | |
| 1 | Create a linked purchase order with the customer as ship-to address | missing | Non si parla di un ordine di acquisto collegato con indirizzo di spedizione del cliente | |
| 2 | Company practice: purchasing code DROPSHIP | missing | Il codice di acquisto DROPSHIP non è menzionato | |

## T01
**Ticket:** When I try to add item 1925-W to a sales order I get an error saying the item is blocked. It was fine last week. What changed and how do I fix it?
**Answer (solution):**

1. Open the Item card for 1925‑W (Items ► Item List ► select the item). 2. In the card, locate the **Block** field. 3. If the value is **Sales** or **All**, change it to **No** (or remove the block). 4. Save the card. 5. Try adding the item to the sales order again. 6. If the block was set by a user, check the audit trail or the user’s recent changes to see who applied the block. 7. If the block was applied automatically (e.g., by a workflow or a scheduled job), investigate that process and adjust its settings if necessary.
**Escalate:** false

| # | Key fact | Judge | Evidence | You agree? |
|---|---|---|---|---|
| 0 | The item card has a Sales Blocked toggle that prevents the item on sales documents | partial | Menziona un campo Block con valore Sales/All sull'Item card, non un toggle Sales Blocked | |
| 1 | Company rule: don't unblock it yourself; check the item's comments for the reason (quality block) and ask the Purchasing key user | contradicted | Dice di cambiare il blocco in No da soli; nessuna menzione dei commenti o del key user Purchasing | |
| 2 | Return orders and credit memos are not affected by the block | missing | Non menziona ordini di reso né note di credito | |

<script lang="ts">
	import { app } from '#lib/store.svelte.ts';
	import { downloadActionsCSV, downloadAudit, downloadSharePointTemplates, exportBackup } from '#lib/export.ts';
</script>

<h2>Microsoft 365 deployment centre</h2>
<div class="notice">
	<strong>Current connection:</strong> Records are stored in Supabase. This page provides export files and the specification for
	optional Microsoft 365 integration. It does not authenticate to Microsoft or write to SharePoint.
</div>
<div class="two">
	<div class="panel">
		<h3>1. SharePoint master lists</h3>
		<p>Create a SharePoint site for management meetings and six lists with unique ID columns:</p>
		<div class="comment"><strong>MM_Participants</strong><small>Name, Email, BusinessUnit, Role, Active</small></div>
		<div class="comment"><strong>MM_Meetings</strong><small>MeetingID, Title, Date, ChairEmail, Agenda, MinutesHTML, ApprovalStatus</small></div>
		<div class="comment"><strong>MM_Actions</strong><small>ActionID, Title, Details, BusinessUnit, OwnerEmail, DueDate, Status, MeetingID, UpdatedAt</small></div>
		<div class="comment"><strong>MM_Comments</strong><small>CommentID, ActionID, AuthorEmail, CommentText, CreatedAt</small></div>
		<div class="comment"><strong>MM_Audit</strong><small>Timestamp, Event, RecordID, Detail, ActorEmail</small></div>
		<div class="comment"><strong>MM_ReminderLog</strong><small>ActionID, RecipientEmail, SentAt, ReminderType, Outcome</small></div>
		<button class="download" onclick={downloadSharePointTemplates}>Download SharePoint CSV templates</button>
	</div>
	<div class="panel">
		<h3>2. Power Automate flows</h3>
		<p><strong>Daily reminder:</strong> Scheduled cloud flow → Get items from MM_Actions → Filter open actions with approaching or past due dates → Get owner email → Send Outlook email → Log reminder.</p>
		<p><strong>Weekly meeting pack:</strong> Scheduled flow → Get open actions → Group by business unit → Generate HTML table → Email chair for review.</p>
		<p><strong>Update intake:</strong> Microsoft Forms or Power Apps update form → Update MM_Actions → Add MM_Comments and MM_Audit record.</p>
		<p><strong>Approval:</strong> Chair approves draft minutes → Store approved HTML in SharePoint document library → Distribute link via Outlook.</p>
		<p class="muted">Implement deduplication and approval gates before enabling scheduled sending.</p>
	</div>
</div>
<div class="two">
	<div class="panel">
		<h3>3. Access control</h3>
		<p>Meeting chair / Secretary: edit and approve all meeting records. Business unit heads: edit their assigned actions and add comments. Participants: read only authorised meetings. IT administrator: manage lists, flows and retention.</p>
		<p><strong>Security:</strong> In this build, access is enforced by Supabase row-level security, not by hiding buttons. Microsoft sign-in can be added by enabling the Azure (Entra ID) provider in Supabase Auth.</p>
	</div>
	<div class="panel">
		<h3>4. Export and migration</h3>
		<p>Export your existing records to import into SharePoint. SharePoint CSV imports may require matching column types and list IDs.</p>
		<div class="toolbar">
			<button onclick={downloadActionsCSV}>Export action register</button>
			{#if app.isSysAdmin}<button class="secondary" onclick={downloadAudit}>Export audit trail</button>{/if}
			<button class="secondary" onclick={exportBackup} disabled={!app.isSecretary && !app.isSysAdmin}>JSON backup (this function)</button>
		</div>
		<p class="muted">Full database backups are handled by Supabase (Dashboard → Database → Backups).</p>
	</div>
</div>

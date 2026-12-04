
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "applications": {
                  Row: {
                    "cover_note": string | null,"created_at": string,"id": string,"listing_id": string,"status": Database["public"]['Enums']["application_status"],"status_changed_at": string,"status_reason": string | null,"student_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cover_note"?: string | null,"created_at"?: string,"id"?: string,"listing_id": string,"status"?: Database["public"]['Enums']["application_status"],"status_changed_at"?: string,"status_reason"?: string | null,"student_id": string
                  }
                  Update: {
                    "cover_note"?: string | null,"created_at"?: string,"id"?: string,"listing_id"?: string,"status"?: Database["public"]['Enums']["application_status"],"status_changed_at"?: string,"status_reason"?: string | null,"student_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "applications_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: false
      referencedRelation: "listings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "applications_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "students"
      referencedColumns: ["profile_id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"created_at": string,"id": number,"new_row": Json | null,"old_row": Json | null,"record_id": string | null,"table_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"created_at"?: string,"id"?: never,"new_row"?: Json | null,"old_row"?: Json | null,"record_id"?: string | null,"table_name": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"created_at"?: string,"id"?: never,"new_row"?: Json | null,"old_row"?: Json | null,"record_id"?: string | null,"table_name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"colleges": {
                  Row: {
                    "approval_mode": string,"email_domains": (string)[],"organisation_id": string,"ukprn": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_mode"?: string,"email_domains"?: (string)[],"organisation_id": string,"ukprn"?: string | null
                  }
                  Update: {
                    "approval_mode"?: string,"email_domains"?: (string)[],"organisation_id"?: string,"ukprn"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "colleges_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: true
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    }
                  ]
                },"documents": {
                  Row: {
                    "checked_at": string | null,"checked_by": string | null,"created_at": string,"expires_on": string | null,"file_name": string,"id": string,"kind": Database["public"]['Enums']["document_kind"],"organisation_id": string,"storage_path": string,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_at"?: string | null,"checked_by"?: string | null,"created_at"?: string,"expires_on"?: string | null,"file_name": string,"id"?: string,"kind": Database["public"]['Enums']["document_kind"],"organisation_id": string,"storage_path": string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "checked_at"?: string | null,"checked_by"?: string | null,"created_at"?: string,"expires_on"?: string | null,"file_name"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["document_kind"],"organisation_id"?: string,"storage_path"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "documents_checked_by_fkey"
      columns: ["checked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"employers": {
                  Row: {
                    "charity_number": string | null,"companies_house_number": string | null,"insurance_expires_on": string | null,"organisation_id": string,"risk_assessment_on": string | null,"safeguarding_lead_email": string | null,"safeguarding_lead_name": string | null,"safeguarding_lead_phone": string | null,"sector": string | null,"size_band": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "charity_number"?: string | null,"companies_house_number"?: string | null,"insurance_expires_on"?: string | null,"organisation_id": string,"risk_assessment_on"?: string | null,"safeguarding_lead_email"?: string | null,"safeguarding_lead_name"?: string | null,"safeguarding_lead_phone"?: string | null,"sector"?: string | null,"size_band"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "charity_number"?: string | null,"companies_house_number"?: string | null,"insurance_expires_on"?: string | null,"organisation_id"?: string,"risk_assessment_on"?: string | null,"safeguarding_lead_email"?: string | null,"safeguarding_lead_name"?: string | null,"safeguarding_lead_phone"?: string | null,"sector"?: string | null,"size_band"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "employers_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: true
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    }
                  ]
                },"hours_logs": {
                  Row: {
                    "created_at": string,"hours": number,"id": string,"note": string | null,"placement_id": string,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["hours_status"],"submitted_by": string | null,"work_date": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"hours": number,"id"?: string,"note"?: string | null,"placement_id": string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["hours_status"],"submitted_by"?: string | null,"work_date": string
                  }
                  Update: {
                    "created_at"?: string,"hours"?: number,"id"?: string,"note"?: string | null,"placement_id"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["hours_status"],"submitted_by"?: string | null,"work_date"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "hours_logs_placement_id_fkey"
      columns: ["placement_id"]
isOneToOne: false
      referencedRelation: "placements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "hours_logs_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "hours_logs_submitted_by_fkey"
      columns: ["submitted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string | null,"membership_role": Database["public"]['Enums']["membership_role"] | null,"organisation_id": string,"token": string,"user_role": Database["public"]['Enums']["user_role"]
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"membership_role"?: Database["public"]['Enums']["membership_role"] | null,"organisation_id": string,"token"?: string,"user_role": Database["public"]['Enums']["user_role"]
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"membership_role"?: Database["public"]['Enums']["membership_role"] | null,"organisation_id"?: string,"token"?: string,"user_role"?: Database["public"]['Enums']["user_role"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_accepted_by_fkey"
      columns: ["accepted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    }
                  ]
                },"listing_pauses": {
                  Row: {
                    "employer_id": string,"listing_id": string,"paused_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "employer_id": string,"listing_id": string,"paused_at"?: string
                  }
                  Update: {
                    "employer_id"?: string,"listing_id"?: string,"paused_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "listing_pauses_employer_id_fkey"
      columns: ["employer_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "listing_pauses_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: true
      referencedRelation: "listings"
      referencedColumns: ["id"]
    }
                  ]
                },"listings": {
                  Row: {
                    "address_line1": string | null,"closed_because_full": boolean,"closing_date": string | null,"created_at": string,"created_by": string | null,"description": string,"employer_id": string,"end_date": string | null,"hours_total": number,"id": string,"latitude": number | null,"longitude": number | null,"pattern": Database["public"]['Enums']["placement_pattern"] | null,"places": number,"postcode": string | null,"published_at": string | null,"region": Database["public"]['Enums']["region"] | null,"remote_mode": Database["public"]['Enums']["remote_mode"],"route_id": number | null,"start_date": string | null,"status": Database["public"]['Enums']["listing_status"],"subjects": (string)[],"title": string,"town": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string | null,"closed_because_full"?: boolean,"closing_date"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string,"employer_id": string,"end_date"?: string | null,"hours_total"?: number,"id"?: string,"latitude"?: number | null,"longitude"?: number | null,"pattern"?: Database["public"]['Enums']["placement_pattern"] | null,"places"?: number,"postcode"?: string | null,"published_at"?: string | null,"region"?: Database["public"]['Enums']["region"] | null,"remote_mode"?: Database["public"]['Enums']["remote_mode"],"route_id"?: number | null,"start_date"?: string | null,"status"?: Database["public"]['Enums']["listing_status"],"subjects"?: (string)[],"title": string,"town"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "address_line1"?: string | null,"closed_because_full"?: boolean,"closing_date"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string,"employer_id"?: string,"end_date"?: string | null,"hours_total"?: number,"id"?: string,"latitude"?: number | null,"longitude"?: number | null,"pattern"?: Database["public"]['Enums']["placement_pattern"] | null,"places"?: number,"postcode"?: string | null,"published_at"?: string | null,"region"?: Database["public"]['Enums']["region"] | null,"remote_mode"?: Database["public"]['Enums']["remote_mode"],"route_id"?: number | null,"start_date"?: string | null,"status"?: Database["public"]['Enums']["listing_status"],"subjects"?: (string)[],"title"?: string,"town"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "listings_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "listings_employer_id_fkey"
      columns: ["employer_id"]
isOneToOne: false
      referencedRelation: "employers"
      referencedColumns: ["organisation_id"]
    },{
      foreignKeyName: "listings_route_id_fkey"
      columns: ["route_id"]
isOneToOne: false
      referencedRelation: "routes"
      referencedColumns: ["id"]
    }
                  ]
                },"memberships": {
                  Row: {
                    "created_at": string,"organisation_id": string,"role": Database["public"]['Enums']["membership_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"organisation_id": string,"role"?: Database["public"]['Enums']["membership_role"],"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"organisation_id"?: string,"role"?: Database["public"]['Enums']["membership_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "memberships_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: false
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "memberships_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"message_threads": {
                  Row: {
                    "application_id": string | null,"created_at": string,"id": string,"placement_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "application_id"?: string | null,"created_at"?: string,"id"?: string,"placement_id"?: string | null
                  }
                  Update: {
                    "application_id"?: string | null,"created_at"?: string,"id"?: string,"placement_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_threads_application_id_fkey"
      columns: ["application_id"]
isOneToOne: true
      referencedRelation: "applications"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_threads_placement_id_fkey"
      columns: ["placement_id"]
isOneToOne: true
      referencedRelation: "placements"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "body": string,"created_at": string,"id": string,"sender_id": string | null,"sender_side": string | null,"thread_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"id"?: string,"sender_id"?: string | null,"sender_side"?: string | null,"thread_id": string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"id"?: string,"sender_id"?: string | null,"sender_side"?: string | null,"thread_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_sender_id_fkey"
      columns: ["sender_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_thread_id_fkey"
      columns: ["thread_id"]
isOneToOne: false
      referencedRelation: "message_threads"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "created_at": string,"emailed_at": string | null,"id": string,"kind": string,"payload": NonNullable<Json>,"read_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"emailed_at"?: string | null,"id"?: string,"kind": string,"payload"?: NonNullable<Json>,"read_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"emailed_at"?: string | null,"id"?: string,"kind"?: string,"payload"?: NonNullable<Json>,"read_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"organisation_status_notes": {
                  Row: {
                    "note": string,"organisation_id": string,"written_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "note": string,"organisation_id": string,"written_at"?: string
                  }
                  Update: {
                    "note"?: string,"organisation_id"?: string,"written_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organisation_status_notes_organisation_id_fkey"
      columns: ["organisation_id"]
isOneToOne: true
      referencedRelation: "organisations"
      referencedColumns: ["id"]
    }
                  ]
                },"organisations": {
                  Row: {
                    "address_line1": string | null,"address_line2": string | null,"created_at": string,"created_by": string | null,"id": string,"latitude": number | null,"longitude": number | null,"name": string,"postcode": string | null,"region": Database["public"]['Enums']["region"] | null,"status": Database["public"]['Enums']["verification_status"],"status_note": string | null,"town": string | null,"type": Database["public"]['Enums']["organisation_type"],"updated_at": string,"verified_at": string | null,"verified_by": string | null,"website": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"latitude"?: number | null,"longitude"?: number | null,"name": string,"postcode"?: string | null,"region"?: Database["public"]['Enums']["region"] | null,"status"?: Database["public"]['Enums']["verification_status"],"status_note"?: string | null,"town"?: string | null,"type": Database["public"]['Enums']["organisation_type"],"updated_at"?: string,"verified_at"?: string | null,"verified_by"?: string | null,"website"?: string | null
                  }
                  Update: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"latitude"?: number | null,"longitude"?: number | null,"name"?: string,"postcode"?: string | null,"region"?: Database["public"]['Enums']["region"] | null,"status"?: Database["public"]['Enums']["verification_status"],"status_note"?: string | null,"town"?: string | null,"type"?: Database["public"]['Enums']["organisation_type"],"updated_at"?: string,"verified_at"?: string | null,"verified_by"?: string | null,"website"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "organisations_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organisations_verified_by_fkey"
      columns: ["verified_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"placement_decisions": {
                  Row: {
                    "decided_at": string,"decided_by": string | null,"placement_id": string,"reason": string | null,"status": Database["public"]['Enums']["placement_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "decided_at"?: string,"decided_by"?: string | null,"placement_id": string,"reason"?: string | null,"status": Database["public"]['Enums']["placement_status"]
                  }
                  Update: {
                    "decided_at"?: string,"decided_by"?: string | null,"placement_id"?: string,"reason"?: string | null,"status"?: Database["public"]['Enums']["placement_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "placement_decisions_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "placement_decisions_placement_id_fkey"
      columns: ["placement_id"]
isOneToOne: false
      referencedRelation: "placements"
      referencedColumns: ["id"]
    }
                  ]
                },"placements": {
                  Row: {
                    "address_line1": string | null,"application_id": string | null,"college_decided_at": string | null,"created_at": string,"description": string | null,"employer_id": string | null,"end_date": string | null,"hours_target": number,"id": string,"invited_employer_contact": string | null,"invited_employer_email": string | null,"invited_employer_name": string | null,"listing_id": string | null,"pattern": Database["public"]['Enums']["placement_pattern"] | null,"paused_by_side": string | null,"postcode": string | null,"remote_mode": Database["public"]['Enums']["remote_mode"] | null,"role_title": string,"source": Database["public"]['Enums']["placement_source"],"start_date": string | null,"status": Database["public"]['Enums']["placement_status"],"status_reason": string | null,"student_id": string,"town": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string | null,"application_id"?: string | null,"college_decided_at"?: string | null,"created_at"?: string,"description"?: string | null,"employer_id"?: string | null,"end_date"?: string | null,"hours_target"?: number,"id"?: string,"invited_employer_contact"?: string | null,"invited_employer_email"?: string | null,"invited_employer_name"?: string | null,"listing_id"?: string | null,"pattern"?: Database["public"]['Enums']["placement_pattern"] | null,"paused_by_side"?: string | null,"postcode"?: string | null,"remote_mode"?: Database["public"]['Enums']["remote_mode"] | null,"role_title": string,"source": Database["public"]['Enums']["placement_source"],"start_date"?: string | null,"status"?: Database["public"]['Enums']["placement_status"],"status_reason"?: string | null,"student_id": string,"town"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "address_line1"?: string | null,"application_id"?: string | null,"college_decided_at"?: string | null,"created_at"?: string,"description"?: string | null,"employer_id"?: string | null,"end_date"?: string | null,"hours_target"?: number,"id"?: string,"invited_employer_contact"?: string | null,"invited_employer_email"?: string | null,"invited_employer_name"?: string | null,"listing_id"?: string | null,"pattern"?: Database["public"]['Enums']["placement_pattern"] | null,"paused_by_side"?: string | null,"postcode"?: string | null,"remote_mode"?: Database["public"]['Enums']["remote_mode"] | null,"role_title"?: string,"source"?: Database["public"]['Enums']["placement_source"],"start_date"?: string | null,"status"?: Database["public"]['Enums']["placement_status"],"status_reason"?: string | null,"student_id"?: string,"town"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "placements_application_id_fkey"
      columns: ["application_id"]
isOneToOne: true
      referencedRelation: "applications"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "placements_employer_id_fkey"
      columns: ["employer_id"]
isOneToOne: false
      referencedRelation: "employers"
      referencedColumns: ["organisation_id"]
    },{
      foreignKeyName: "placements_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: false
      referencedRelation: "listings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "placements_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "students"
      referencedColumns: ["profile_id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"full_name": string | null,"id": string,"preferred_name": string | null,"role": Database["public"]['Enums']["user_role"] | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"full_name"?: string | null,"id": string,"preferred_name"?: string | null,"role"?: Database["public"]['Enums']["user_role"] | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"full_name"?: string | null,"id"?: string,"preferred_name"?: string | null,"role"?: Database["public"]['Enums']["user_role"] | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"reports": {
                  Row: {
                    "about_user_id": string | null,"body": string,"category": Database["public"]['Enums']["report_category"],"created_at": string,"handled_at": string | null,"handled_by": string | null,"id": string,"listing_id": string | null,"placement_id": string | null,"raised_by": string | null,"status": Database["public"]['Enums']["report_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "about_user_id"?: string | null,"body": string,"category": Database["public"]['Enums']["report_category"],"created_at"?: string,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"listing_id"?: string | null,"placement_id"?: string | null,"raised_by"?: string | null,"status"?: Database["public"]['Enums']["report_status"]
                  }
                  Update: {
                    "about_user_id"?: string | null,"body"?: string,"category"?: Database["public"]['Enums']["report_category"],"created_at"?: string,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"listing_id"?: string | null,"placement_id"?: string | null,"raised_by"?: string | null,"status"?: Database["public"]['Enums']["report_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "reports_about_user_id_fkey"
      columns: ["about_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reports_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reports_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: false
      referencedRelation: "listings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reports_placement_id_fkey"
      columns: ["placement_id"]
isOneToOne: false
      referencedRelation: "placements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reports_raised_by_fkey"
      columns: ["raised_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"routes": {
                  Row: {
                    "id": number,"name": string,"slug": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id": number,"name": string,"slug": string
                  }
                  Update: {
                    "id"?: number,"name"?: string,"slug"?: string
                  }
                  Relationships: [
                    
                  ]
                },"students": {
                  Row: {
                    "college_email": string | null,"college_id": string | null,"college_link_status": Database["public"]['Enums']["college_link_status"],"created_at": string,"date_of_birth": string | null,"latitude": number | null,"longitude": number | null,"needs_notes": string | null,"phone": string | null,"postcode": string | null,"profile_id": string,"route_id": number | null,"t_level_subject": string | null,"updated_at": string,"year_of_study": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "college_email"?: string | null,"college_id"?: string | null,"college_link_status"?: Database["public"]['Enums']["college_link_status"],"created_at"?: string,"date_of_birth"?: string | null,"latitude"?: number | null,"longitude"?: number | null,"needs_notes"?: string | null,"phone"?: string | null,"postcode"?: string | null,"profile_id": string,"route_id"?: number | null,"t_level_subject"?: string | null,"updated_at"?: string,"year_of_study"?: number | null
                  }
                  Update: {
                    "college_email"?: string | null,"college_id"?: string | null,"college_link_status"?: Database["public"]['Enums']["college_link_status"],"created_at"?: string,"date_of_birth"?: string | null,"latitude"?: number | null,"longitude"?: number | null,"needs_notes"?: string | null,"phone"?: string | null,"postcode"?: string | null,"profile_id"?: string,"route_id"?: number | null,"t_level_subject"?: string | null,"updated_at"?: string,"year_of_study"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "students_college_id_fkey"
      columns: ["college_id"]
isOneToOne: false
      referencedRelation: "colleges"
      referencedColumns: ["organisation_id"]
    },{
      foreignKeyName: "students_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "students_route_id_fkey"
      columns: ["route_id"]
isOneToOne: false
      referencedRelation: "routes"
      referencedColumns: ["id"]
    }
                  ]
                },"thread_writers": {
                  Row: {
                    "full_name": string | null,"thread_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "full_name"?: string | null,"thread_id": string,"user_id": string
                  }
                  Update: {
                    "full_name"?: string | null,"thread_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "thread_writers_thread_id_fkey"
      columns: ["thread_id"]
isOneToOne: false
      referencedRelation: "message_threads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "thread_writers_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_invitation":
{ Args: { "p_token": string }; Returns: Database["public"]['Enums']["user_role"]
                           },
"accept_offer":
{ Args: { "p_application_id": string }; Returns: string
                           },
"admin_check_document":
{ Args: { "p_document_id": string,"p_expires_on"?: string }; Returns: undefined
                           },
"admin_set_organisation_status":
{ Args: { "p_note"?: string,"p_organisation_id": string,"p_status": Database["public"]['Enums']["verification_status"] }; Returns: undefined
                           },
"admin_set_report_status":
{ Args: { "p_report_id": string,"p_status": Database["public"]['Enums']["report_status"] }; Returns: undefined
                           },
"admin_verify_employer":
{ Args: { "p_employer_version": string,"p_organisation_id": string,"p_organisation_version": string }; Returns: undefined
                           },
"apply_to_listing":
{ Args: { "p_cover_note"?: string,"p_listing_id": string }; Returns: string
                           },
"audit_entries":
{ Args: { "p_record_id"?: string,"p_table_name"?: string }; Returns: {
              "action": string,"actor_id": string,"created_at": string,"new_row": Json,"old_row": Json,"record_id": string,"seq": number,"table_name": string
            }[]
                           },
"cancel_invitation":
{ Args: { "p_invitation_id": string }; Returns: undefined
                           },
"college_settings":
{ Args: { "p_college_id": string }; Returns: {
              "approval_mode": string,"email_domains": (string)[],"organisation_id": string,"ukprn": string
            }[]
                           },
"complete_student_onboarding":
{ Args: { "p_college_id": string,"p_date_of_birth": string,"p_full_name": string,"p_postcode": string,"p_route_id": number,"p_t_level_subject": string,"p_year_of_study": number }; Returns: Database["public"]['Enums']["college_link_status"]
                           },
"concerns":
{ Args: Record<PropertyKey, never>; Returns: {
              "about_user_id": string | null,
"body": string,
"category": Database["public"]['Enums']["report_category"],
"created_at": string,
"handled_at": string | null,
"handled_by": string | null,
"id": string,
"listing_id": string | null,
"placement_id": string | null,
"raised_by": string | null,
"status": Database["public"]['Enums']["report_status"]
            }[]
                          SetofOptions: {
        from: "*"
        to: "reports"
        isOneToOne: false
        isSetofReturn: true
      } },
"create_employer_organisation":
{ Args: { "p_address_line1"?: string,"p_charity_number"?: string,"p_companies_house_number"?: string,"p_name": string,"p_postcode": string,"p_region": Database["public"]['Enums']["region"],"p_sector"?: string,"p_size_band"?: string,"p_town"?: string,"p_website"?: string }; Returns: string
                           },
"decide_placement":
{ Args: { "p_approve": boolean,"p_placement_id": string,"p_reason"?: string }; Returns: undefined
                           },
"employer_student_summaries":
{ Args: Record<PropertyKey, never>; Returns: {
              "college_name": string,"route_name": string,"student_id": string,"t_level_subject": string
            }[]
                           },
"invitation_preview":
{ Args: { "p_token": string }; Returns: {
              "email_matches": boolean,"expires_at": string,"membership_role": Database["public"]['Enums']["membership_role"],"organisation_name": string,"organisation_type": Database["public"]['Enums']["organisation_type"],"user_role": Database["public"]['Enums']["user_role"]
            }[]
                           },
"invite_to_organisation":
{ Args: { "p_email": string,"p_membership_role"?: Database["public"]['Enums']["membership_role"],"p_organisation_id": string,"p_user_role": Database["public"]['Enums']["user_role"] }; Returns: string
                           },
"leave_organisation":
{ Args: { "p_organisation_id": string }; Returns: undefined
                           },
"log_hours":
{ Args: { "p_hours": number,"p_note"?: string,"p_placement_id": string,"p_work_date": string }; Returns: string
                           },
"log_self_found_placement":
{ Args: { "p_employer_contact"?: string,"p_employer_email"?: string,"p_employer_id"?: string,"p_employer_name"?: string,"p_end_date": string,"p_hours_target"?: number,"p_role_title": string,"p_start_date": string }; Returns: string
                           },
"my_invitations":
{ Args: Record<PropertyKey, never>; Returns: {
              "expires_at": string,"membership_role": Database["public"]['Enums']["membership_role"],"organisation_name": string,"organisation_type": Database["public"]['Enums']["organisation_type"],"token": string,"user_role": Database["public"]['Enums']["user_role"]
            }[]
                           },
"national_placement_stats":
{ Args: Record<PropertyKey, never>; Returns: {
              "applications": number,"live_listings": number,"placements_complete": number,"placements_running": number,"places_available": number,"region": Database["public"]['Enums']["region"],"route_id": number,"route_name": string,"students_seeking": number
            }[]
                           },
"organisation_members":
{ Args: { "p_organisation_id": string }; Returns: {
              "email": string,"full_name": string,"joined_at": string,"role": Database["public"]['Enums']["membership_role"],"user_id": string
            }[]
                           },
"resubmit_organisation":
{ Args: { "p_organisation_id": string }; Returns: undefined
                           },
"review_hours":
{ Args: { "p_confirm": boolean,"p_expected_hours"?: number,"p_hours_log_id": string,"p_note"?: string }; Returns: undefined
                           },
"set_application_status":
{ Args: { "p_application_id": string,"p_reason"?: string,"p_status": Database["public"]['Enums']["application_status"] }; Returns: undefined
                           },
"set_listing_status":
{ Args: { "p_listing_id": string,"p_status": Database["public"]['Enums']["listing_status"] }; Returns: undefined
                           },
"set_membership_role":
{ Args: { "p_organisation_id": string,"p_role": Database["public"]['Enums']["membership_role"],"p_user_id": string }; Returns: undefined
                           },
"set_placement_status":
{ Args: { "p_placement_id": string,"p_reason"?: string,"p_status": Database["public"]['Enums']["placement_status"] }; Returns: undefined
                           },
"set_student_college_link":
{ Args: { "p_status": Database["public"]['Enums']["college_link_status"],"p_student_id": string }; Returns: undefined
                           },
"thread_participants":
{ Args: { "p_thread_id": string }; Returns: {
              "full_name": string,"side": string,"user_id": string
            }[]
                           },
"withdraw_application":
{ Args: { "p_application_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "application_status": "applied"|"shortlisted"|"offered"|"accepted"|"rejected"|"withdrawn","college_link_status": "pending"|"confirmed"|"rejected","document_kind": "insurance"|"risk_assessment"|"agreement"|"other","hours_status": "submitted"|"confirmed"|"queried","listing_status": "draft"|"live"|"paused"|"closed","membership_role": "member"|"admin","organisation_type": "college"|"employer"|"dfe","placement_pattern": "block"|"day_release"|"mixed","placement_source": "platform"|"self_found","placement_status": "awaiting_approval"|"approved"|"rejected"|"cancelled"|"in_progress"|"paused"|"complete"|"ended_early","region": "north_east"|"north_west"|"yorkshire_and_the_humber"|"east_midlands"|"west_midlands"|"east_of_england"|"london"|"south_east"|"south_west","remote_mode": "on_site"|"hybrid"|"remote","report_category": "safeguarding"|"conduct"|"health_and_safety"|"listing"|"other","report_status": "open"|"investigating"|"closed","user_role": "student"|"employer"|"college"|"dfe"|"admin","verification_status": "pending"|"verified"|"rejected"|"suspended"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "application_status": ["applied", "shortlisted", "offered", "accepted", "rejected", "withdrawn"],"college_link_status": ["pending", "confirmed", "rejected"],"document_kind": ["insurance", "risk_assessment", "agreement", "other"],"hours_status": ["submitted", "confirmed", "queried"],"listing_status": ["draft", "live", "paused", "closed"],"membership_role": ["member", "admin"],"organisation_type": ["college", "employer", "dfe"],"placement_pattern": ["block", "day_release", "mixed"],"placement_source": ["platform", "self_found"],"placement_status": ["awaiting_approval", "approved", "rejected", "cancelled", "in_progress", "paused", "complete", "ended_early"],"region": ["north_east", "north_west", "yorkshire_and_the_humber", "east_midlands", "west_midlands", "east_of_england", "london", "south_east", "south_west"],"remote_mode": ["on_site", "hybrid", "remote"],"report_category": ["safeguarding", "conduct", "health_and_safety", "listing", "other"],"report_status": ["open", "investigating", "closed"],"user_role": ["student", "employer", "college", "dfe", "admin"],"verification_status": ["pending", "verified", "rejected", "suspended"]
          }
        }
} as const

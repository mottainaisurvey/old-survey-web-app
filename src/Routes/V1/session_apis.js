// Enumeration Session APIs for Property Enumeration System
// Week 3 Implementation - Session Management

const express = require('express');
const router = express.Router();
const EnumerationSession = require('../../Models/EnumerationSession');
const Building = require('../../Models/Building');
const { authenticatePropertyEnumeration } = require('../../Middlewares/propertyEnumerationAuth');

/**
 * POST /sessions/start
 * Start a new enumeration session
 * 
 * Request body:
 * {
 *   lotCode: string (required)
 *   notes?: string
 * }
 */
router.post('/sessions/start', authenticatePropertyEnumeration(), async (req, res) => {
  try {
    const { lotCode, notes } = req.body;
    
    // Validation
    if (!lotCode) {
      return res.status(400).json({
        success: false,
        error: 'Lot code is required'
      });
    }
    
    // Check if user already has an active session
    const activeSession = await EnumerationSession.findOne({
      userId: req.user._id,
      companyId: req.companyId,
      endTime: null,
      isActive: true
    });
    
    if (activeSession) {
      return res.status(400).json({
        success: false,
        error: 'You already have an active session. Please end it before starting a new one.',
        details: {
          sessionId: activeSession.sessionId,
          startTime: activeSession.startTime,
          lotCode: activeSession.lotCode
        }
      });
    }
    
    // Create new session
    const session = new EnumerationSession({
      userId: req.user._id,
      companyId: req.companyId,
      lotCode,
      notes: notes || '',
      startTime: new Date(),
      isActive: true
    });
    
    await session.save();
    
    res.status(201).json({
      success: true,
      data: {
        session: {
          sessionId: session.sessionId,
          lotCode: session.lotCode,
          startTime: session.startTime,
          notes: session.notes,
          isActive: session.isActive
        }
      },
      message: 'Enumeration session started successfully'
    });
    
  } catch (error) {
    console.error('[SessionAPI] Error starting session:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to start enumeration session',
      details: error.message
    });
  }
});

/**
 * POST /sessions/:sessionId/end
 * End an active enumeration session
 * 
 * Request body:
 * {
 *   notes?: string (optional final notes)
 * }
 */
router.post('/sessions/:sessionId/end', authenticatePropertyEnumeration(), async (req, res) => {
  try {
    const { sessionId } = req.params;
    const { notes } = req.body;
    
    // Find active session
    const session = await EnumerationSession.findOne({
      sessionId,
      userId: req.user._id,
      companyId: req.companyId,
      isActive: true
    });
    
    if (!session) {
      return res.status(404).json({
        success: false,
        error: 'Active session not found',
        details: {
          sessionId
        }
      });
    }
    
    // Calculate session statistics
    const endTime = new Date();
    const durationMs = endTime - session.startTime;
    const durationMinutes = Math.floor(durationMs / 60000);
    
    // Count buildings enumerated during this session
    const buildingsEnumerated = await Building.countDocuments({
      enumeratorId: req.user._id,
      companyId: req.companyId,
      lotCode: session.lotCode,
      enumeratedAt: {
        $gte: session.startTime,
        $lte: endTime
      }
    });
    
    // Update session
    session.endTime = endTime;
    session.durationMinutes = durationMinutes;
    session.buildingsEnumerated = buildingsEnumerated;
    session.isActive = false;
    
    if (notes) {
      session.notes = session.notes ? `${session.notes}\n\nEnd notes: ${notes}` : notes;
    }
    
    await session.save();
    
    res.json({
      success: true,
      data: {
        session: {
          sessionId: session.sessionId,
          lotCode: session.lotCode,
          startTime: session.startTime,
          endTime: session.endTime,
          durationMinutes: session.durationMinutes,
          buildingsEnumerated: session.buildingsEnumerated,
          notes: session.notes,
          isActive: session.isActive
        }
      },
      message: 'Enumeration session ended successfully'
    });
    
  } catch (error) {
    console.error('[SessionAPI] Error ending session:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to end enumeration session',
      details: error.message
    });
  }
});

/**
 * GET /sessions
 * List enumeration sessions with pagination and filtering
 * 
 * Query parameters:
 * - page: number (default: 1)
 * - limit: number (default: 20)
 * - lotCode: string (optional filter)
 * - isActive: boolean (optional filter)
 * - startDate: ISO date string (optional filter)
 * - endDate: ISO date string (optional filter)
 */
router.get('/sessions', authenticatePropertyEnumeration(), async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      lotCode,
      isActive,
      startDate,
      endDate
    } = req.query;
    
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;
    
    // Build query
    const query = {
      companyId: req.companyId
    };
    
    // Filter by user if not admin
    if (req.user.role !== 'admin') {
      query.userId = req.user._id;
    }
    
    if (lotCode) {
      query.lotCode = lotCode;
    }
    
    if (isActive !== undefined) {
      query.isActive = isActive === 'true';
    }
    
    if (startDate || endDate) {
      query.startTime = {};
      if (startDate) {
        query.startTime.$gte = new Date(startDate);
      }
      if (endDate) {
        query.startTime.$lte = new Date(endDate);
      }
    }
    
    // Execute query
    const [sessions, total] = await Promise.all([
      EnumerationSession.find(query)
        .sort({ startTime: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate('userId', 'name email fullName')
        .lean(),
      EnumerationSession.countDocuments(query)
    ]);
    
    res.json({
      success: true,
      data: {
        sessions,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          pages: Math.ceil(total / limitNum)
        }
      }
    });
    
  } catch (error) {
    console.error('[SessionAPI] Error listing sessions:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve enumeration sessions',
      details: error.message
    });
  }
});

/**
 * GET /sessions/:sessionId
 * Get detailed information about a specific session
 */
router.get('/sessions/:sessionId', authenticatePropertyEnumeration(), async (req, res) => {
  try {
    const { sessionId } = req.params;
    
    // Build query
    const query = {
      sessionId,
      companyId: req.companyId
    };
    
    // Filter by user if not admin
    if (req.user.role !== 'admin') {
      query.userId = req.user._id;
    }
    
    const session = await EnumerationSession.findOne(query)
      .populate('userId', 'name email fullName')
      .lean();
    
    if (!session) {
      return res.status(404).json({
        success: false,
        error: 'Session not found',
        details: { sessionId }
      });
    }
    
    // Get buildings enumerated during this session
    const buildings = await Building.find({
      enumeratorId: session.userId._id,
      companyId: req.companyId,
      lotCode: session.lotCode,
      enumeratedAt: {
        $gte: session.startTime,
        ...(session.endTime && { $lte: session.endTime })
      }
    })
    .select('buildingId address buildingName propertyType numberOfUnits enumeratedAt')
    .lean();
    
    res.json({
      success: true,
      data: {
        session,
        buildings
      }
    });
    
  } catch (error) {
    console.error('[SessionAPI] Error getting session:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve session details',
      details: error.message
    });
  }
});

/**
 * GET /sessions/statistics
 * Get session statistics for the current user or company
 * 
 * Query parameters:
 * - period: 'day' | 'week' | 'month' | 'all' (default: 'month')
 * - userId: string (optional, admin only)
 */
router.get('/sessions/statistics', authenticatePropertyEnumeration(), async (req, res) => {
  try {
    const { period = 'month', userId } = req.query;
    
    // Build query
    const query = {
      companyId: req.companyId
    };
    
    // Filter by user
    if (userId && req.user.role === 'admin') {
      query.userId = userId;
    } else {
      query.userId = req.user._id;
    }
    
    // Add date filter based on period
    if (period !== 'all') {
      const now = new Date();
      const startDate = new Date();
      
      switch (period) {
        case 'day':
          startDate.setHours(0, 0, 0, 0);
          break;
        case 'week':
          startDate.setDate(now.getDate() - 7);
          break;
        case 'month':
          startDate.setMonth(now.getMonth() - 1);
          break;
      }
      
      query.startTime = { $gte: startDate };
    }
    
    // Get statistics
    const sessions = await EnumerationSession.find(query).lean();
    
    const statistics = {
      period,
      totalSessions: sessions.length,
      activeSessions: sessions.filter(s => s.isActive).length,
      completedSessions: sessions.filter(s => !s.isActive).length,
      totalBuildingsEnumerated: sessions.reduce((sum, s) => sum + (s.buildingsEnumerated || 0), 0),
      totalDurationMinutes: sessions.reduce((sum, s) => sum + (s.durationMinutes || 0), 0),
      averageBuildingsPerSession: 0,
      averageDurationMinutes: 0,
      lotBreakdown: {}
    };
    
    // Calculate averages
    const completedSessions = sessions.filter(s => !s.isActive);
    if (completedSessions.length > 0) {
      statistics.averageBuildingsPerSession = Math.round(
        statistics.totalBuildingsEnumerated / completedSessions.length
      );
      statistics.averageDurationMinutes = Math.round(
        statistics.totalDurationMinutes / completedSessions.length
      );
    }
    
    // Lot breakdown
    sessions.forEach(session => {
      if (!statistics.lotBreakdown[session.lotCode]) {
        statistics.lotBreakdown[session.lotCode] = {
          sessions: 0,
          buildings: 0,
          durationMinutes: 0
        };
      }
      statistics.lotBreakdown[session.lotCode].sessions++;
      statistics.lotBreakdown[session.lotCode].buildings += session.buildingsEnumerated || 0;
      statistics.lotBreakdown[session.lotCode].durationMinutes += session.durationMinutes || 0;
    });
    
    res.json({
      success: true,
      data: {
        statistics
      }
    });
    
  } catch (error) {
    console.error('[SessionAPI] Error getting statistics:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve session statistics',
      details: error.message
    });
  }
});


// ============================================================================
// ADVANCED ANALYTICS ROUTES - Week 4 Phase 2
// ============================================================================

/**
 * GET /analytics/sessions
 * Advanced session analytics with time-series data
 * 
 * Query parameters:
 * - startDate (optional): ISO date string
 * - endDate (optional): ISO date string
 * - groupBy (optional): 'day' | 'week' | 'month' (default: 'day')
 * - lotCode (optional): Filter by lot code
 * - userId (optional): Filter by user (admin only)
 */
router.get('/analytics/sessions', authenticatePropertyEnumeration(), async (req, res) => {
  try {
    const { startDate, endDate, groupBy = 'day', lotCode, userId } = req.query;
    
    // Build query
    const query = {
      companyId: req.companyId
    };
    
    if (startDate || endDate) {
      query.startTime = {};
      if (startDate) query.startTime.$gte = new Date(startDate);
      if (endDate) query.startTime.$lte = new Date(endDate);
    }
    
    if (lotCode) query.lotCode = lotCode;
    if (userId) query.userId = userId;
    
    // Fetch sessions
    const sessions = await EnumerationSession.find(query).sort({ startTime: 1 });
    
    // Time-series aggregation
    const timeSeries = {};
    const lotBreakdown = {};
    const supervisorPerformance = {};
    
    sessions.forEach(session => {
      // Time-series grouping
      const date = new Date(session.startTime);
      let key;
      if (groupBy === 'week') {
        const weekStart = new Date(date);
        weekStart.setDate(date.getDate() - date.getDay());
        key = weekStart.toISOString().split('T')[0];
      } else if (groupBy === 'month') {
        key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      } else {
        key = date.toISOString().split('T')[0];
      }
      
      if (!timeSeries[key]) {
        timeSeries[key] = {
          date: key,
          sessions: 0,
          buildings: 0,
          activeSessions: 0,
          completedSessions: 0
        };
      }
      
      timeSeries[key].sessions++;
      timeSeries[key].buildings += session.buildingsEnumerated || 0;
      if (session.isActive) {
        timeSeries[key].activeSessions++;
      } else {
        timeSeries[key].completedSessions++;
      }
      
      // Lot breakdown
      if (!lotBreakdown[session.lotCode]) {
        lotBreakdown[session.lotCode] = {
          lotCode: session.lotCode,
          sessions: 0,
          buildings: 0,
          supervisors: new Set()
        };
      }
      lotBreakdown[session.lotCode].sessions++;
      lotBreakdown[session.lotCode].buildings += session.buildingsEnumerated || 0;
      lotBreakdown[session.lotCode].supervisors.add(session.userId.toString());
      
      // Supervisor performance
      const supervisorId = session.userId.toString();
      if (!supervisorPerformance[supervisorId]) {
        supervisorPerformance[supervisorId] = {
          userId: session.userId,
          sessions: 0,
          buildings: 0,
          totalDuration: 0,
          lots: new Set()
        };
      }
      supervisorPerformance[supervisorId].sessions++;
      supervisorPerformance[supervisorId].buildings += session.buildingsEnumerated || 0;
      supervisorPerformance[supervisorId].totalDuration += session.durationMinutes || 0;
      supervisorPerformance[supervisorId].lots.add(session.lotCode);
    });
    
    // Convert Sets to counts
    Object.keys(lotBreakdown).forEach(key => {
      lotBreakdown[key].supervisors = lotBreakdown[key].supervisors.size;
    });
    
    Object.keys(supervisorPerformance).forEach(key => {
      supervisorPerformance[key].lots = supervisorPerformance[key].lots.size;
      supervisorPerformance[key].avgBuildingsPerSession = 
        supervisorPerformance[key].sessions > 0 
          ? (supervisorPerformance[key].buildings / supervisorPerformance[key].sessions).toFixed(2)
          : 0;
    });
    
    res.json({
      success: true,
      data: {
        timeSeries: Object.values(timeSeries),
        lotBreakdown: Object.values(lotBreakdown),
        supervisorPerformance: Object.values(supervisorPerformance),
        overall: {
          totalSessions: sessions.length,
          totalBuildings: sessions.reduce((sum, s) => sum + (s.buildingsEnumerated || 0), 0),
          activeSessions: sessions.filter(s => s.isActive).length,
          completedSessions: sessions.filter(s => !s.isActive).length
        }
      }
    });
    
  } catch (error) {
    console.error('[Analytics] Error getting advanced analytics:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve analytics',
      details: error.message
    });
  }
});

/**
 * GET /analytics/sessions/supervisor-performance
 * Detailed supervisor performance metrics
 * 
 * Query parameters:
 * - startDate (optional): ISO date string
 * - endDate (optional): ISO date string
 * - lotCode (optional): Filter by lot code
 */
router.get('/analytics/sessions/supervisor-performance', authenticatePropertyEnumeration(), async (req, res) => {
  try {
    const { startDate, endDate, lotCode } = req.query;
    
    // Build query
    const query = {
      companyId: req.companyId
    };
    
    if (startDate || endDate) {
      query.startTime = {};
      if (startDate) query.startTime.$gte = new Date(startDate);
      if (endDate) query.startTime.$lte = new Date(endDate);
    }
    
    if (lotCode) query.lotCode = lotCode;
    
    // Fetch sessions
    const sessions = await EnumerationSession.find(query);
    
    // Group by supervisor
    const supervisorMetrics = {};
    
    sessions.forEach(session => {
      const supervisorId = session.userId.toString();
      
      if (!supervisorMetrics[supervisorId]) {
        supervisorMetrics[supervisorId] = {
          userId: session.userId,
          totalSessions: 0,
          activeSessions: 0,
          completedSessions: 0,
          totalBuildings: 0,
          totalDuration: 0,
          lots: new Set(),
          avgSessionDuration: 0,
          avgBuildingsPerSession: 0,
          productivityScore: 0
        };
      }
      
      const metrics = supervisorMetrics[supervisorId];
      metrics.totalSessions++;
      if (session.isActive) {
        metrics.activeSessions++;
      } else {
        metrics.completedSessions++;
      }
      metrics.totalBuildings += session.buildingsEnumerated || 0;
      metrics.totalDuration += session.durationMinutes || 0;
      metrics.lots.add(session.lotCode);
    });
    
    // Calculate averages and scores
    Object.keys(supervisorMetrics).forEach(key => {
      const metrics = supervisorMetrics[key];
      metrics.lots = metrics.lots.size;
      metrics.avgSessionDuration = metrics.completedSessions > 0
        ? (metrics.totalDuration / metrics.completedSessions).toFixed(2)
        : 0;
      metrics.avgBuildingsPerSession = metrics.totalSessions > 0
        ? (metrics.totalBuildings / metrics.totalSessions).toFixed(2)
        : 0;
      
      // Productivity score (0-100)
      // Based on: buildings per session (40%), session completion rate (30%), lot coverage (30%)
      const buildingsScore = Math.min(parseFloat(metrics.avgBuildingsPerSession) * 10, 40);
      const completionScore = metrics.totalSessions > 0
        ? (metrics.completedSessions / metrics.totalSessions) * 30
        : 0;
      const lotScore = Math.min(metrics.lots * 10, 30);
      
      metrics.productivityScore = (buildingsScore + completionScore + lotScore).toFixed(2);
    });
    
    // Sort by productivity score
    const sortedMetrics = Object.values(supervisorMetrics).sort(
      (a, b) => parseFloat(b.productivityScore) - parseFloat(a.productivityScore)
    );
    
    res.json({
      success: true,
      data: {
        supervisors: sortedMetrics,
        summary: {
          totalSupervisors: sortedMetrics.length,
          avgProductivityScore: sortedMetrics.length > 0
            ? (sortedMetrics.reduce((sum, s) => sum + parseFloat(s.productivityScore), 0) / sortedMetrics.length).toFixed(2)
            : 0
        }
      }
    });
    
  } catch (error) {
    console.error('[Analytics] Error getting supervisor performance:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve supervisor performance',
      details: error.message
    });
  }
});

/**
 * GET /analytics/sessions/export
 * Export session data in various formats
 * 
 * Query parameters:
 * - format (required): 'csv' | 'excel' | 'pdf'
 * - startDate (optional): ISO date string
 * - endDate (optional): ISO date string
 * - lotCode (optional): Filter by lot code
 * - userId (optional): Filter by user (admin only)
 */
router.get('/analytics/sessions/export', authenticatePropertyEnumeration(), async (req, res) => {
  try {
    const { format, startDate, endDate, lotCode, userId } = req.query;
    
    if (!format || !['csv', 'excel', 'pdf'].includes(format)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid format. Must be csv, excel, or pdf'
      });
    }
    
    // Build query
    const query = {
      companyId: req.companyId
    };
    
    if (startDate || endDate) {
      query.startTime = {};
      if (startDate) query.startTime.$gte = new Date(startDate);
      if (endDate) query.startTime.$lte = new Date(endDate);
    }
    
    if (lotCode) query.lotCode = lotCode;
    if (userId) query.userId = userId;
    
    // Fetch sessions
    const sessions = await EnumerationSession.find(query).sort({ startTime: -1 });
    
    // Prepare data for export
    const exportData = sessions.map(session => ({
      'Session ID': session.sessionId,
      'Lot Code': session.lotCode,
      'User ID': session.userId,
      'Start Time': session.startTime.toISOString(),
      'End Time': session.endTime ? session.endTime.toISOString() : 'Active',
      'Duration (min)': session.durationMinutes || 0,
      'Buildings': session.buildingsEnumerated || 0,
      'Status': session.isActive ? 'Active' : 'Completed',
      'Notes': session.notes || ''
    }));
    
    // CSV Export
    if (format === 'csv') {
      const { Parser } = require('json2csv');
      const parser = new Parser();
      const csv = parser.parse(exportData);
      
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename=sessions_${Date.now()}.csv`);
      return res.send(csv);
    }
    
    // Excel Export
    if (format === 'excel') {
      const ExcelJS = require('exceljs');
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Sessions');
      
      // Add headers
      worksheet.columns = Object.keys(exportData[0] || {}).map(key => ({
        header: key,
        key: key,
        width: 20
      }));
      
      // Add data
      exportData.forEach(row => worksheet.addRow(row));
      
      // Style headers
      worksheet.getRow(1).font = { bold: true };
      worksheet.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE0E0E0' }
      };
      
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename=sessions_${Date.now()}.xlsx`);
      
      return workbook.xlsx.write(res).then(() => {
        res.end();
      });
    }
    
    // PDF Export
    if (format === 'pdf') {
      const PDFDocument = require('pdfkit');
      const doc = new PDFDocument({ margin: 50 });
      
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename=sessions_${Date.now()}.pdf`);
      
      doc.pipe(res);
      
      // Title
      doc.fontSize(20).text('Session Analytics Report', { align: 'center' });
      doc.moveDown();
      doc.fontSize(12).text(`Generated: ${new Date().toLocaleString()}`, { align: 'center' });
      doc.moveDown(2);
      
      // Summary
      doc.fontSize(14).text('Summary', { underline: true });
      doc.moveDown(0.5);
      doc.fontSize(10).text(`Total Sessions: ${sessions.length}`);
      doc.text(`Total Buildings: ${sessions.reduce((sum, s) => sum + (s.buildingsEnumerated || 0), 0)}`);
      doc.text(`Active Sessions: ${sessions.filter(s => s.isActive).length}`);
      doc.text(`Completed Sessions: ${sessions.filter(s => !s.isActive).length}`);
      doc.moveDown(2);
      
      // Sessions table
      doc.fontSize(14).text('Sessions', { underline: true });
      doc.moveDown(0.5);
      
      exportData.slice(0, 20).forEach((session, index) => {
        doc.fontSize(10);
        doc.text(`${index + 1}. ${session['Lot Code']} - ${session['Buildings']} buildings - ${session['Status']}`, {
          continued: false
        });
        doc.fontSize(8).text(`   Started: ${session['Start Time']}`, { color: '#666666' });
        doc.moveDown(0.5);
      });
      
      if (exportData.length > 20) {
        doc.text(`... and ${exportData.length - 20} more sessions`);
      }
      
      doc.end();
      return;
    }
    
  } catch (error) {
    console.error('[Analytics] Error exporting data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to export data',
      details: error.message
    });
  }
});

module.exports = router;
